// Rewards Shop, school side: set up the rewards students buy with Gyanix, give out what they bought,
// open or close the shop. Students use it in ccpc-students (Study Zone > Shop).
// Loaded with the other quiz tools; uses the QZ helpers from qz-common.js.
// API: app/api/rewards-admin/route.js (rules: lib/shop-core.mjs).
(function () {
  'use strict';

  const QZ = (window.QZ = window.QZ || {});
  const esc = QZ.esc;
  const MARK = '💠';

  const STATUS = {
    pending: ['Waiting', 'bg-amber-50 text-amber-800'], fulfilled: ['Given', 'bg-emerald-50 text-emerald-700'],
    rejected: ['Not approved', 'bg-rose-50 text-rose-700'], cancelled: ['Cancelled', 'bg-slate-100 text-slate-500'],
  };
  const KIND = { digital: 'Digital extra', privilege: 'Class privilege', item: 'Real item' };
  const ICONS = ['🎁', '🥇', '🧙', '💺', '🧑‍🏫', '🍫', '✏️', '📓', '🎟️', '🏅', '⭐', '🎨'];

  let host = null;
  let shop = null;           // get_shop answer
  let tab = 'orders';
  let filter = 'pending';
  let search = '';
  let orders = null;         // list_orders answer
  let classes = null;

  async function api(action, payload) {
    let res;
    try {
      res = await fetch('/api/rewards-admin', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: payload || {}, user_id: QZ.userId() }),
      });
    } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.result !== 'success') {
      const err = new Error((body && body.message) || `Server error (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  const chip = (map, key) => `<span class="qz-chip ${(map[key] || ['', ''])[1]}">${esc((map[key] || [key])[0])}</span>`;
  const when = v => (v ? QZ.fmtDateTime(v) : '—');
  const toLocal = v => { if (!v) return ''; const d = new Date(v); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
  const fromLocal = v => (v ? new Date(v).toISOString() : null);
  const num = n => Math.round(Number(n) || 0).toLocaleString('en-US');

  // ── The page ──────────────────────────────────────────────────────────────

  async function mount(el) {
    QZ.injectStyle();
    host = el;
    host.classList.add('qz-page');
    host.innerHTML = '<div class="py-16 text-center text-indigo-500"><span class="qz-spin"></span></div>';
    try {
      shop = await api('get_shop');
      orders = null;
      await draw();
    } catch (err) {
      host.innerHTML = `<p class="py-16 text-center text-sm font-bold text-red-600">${esc(err.message)}</p>`;
    }
  }

  async function draw() {
    if (!host || !host.isConnected) return;
    const tabs = [['orders', `Orders${shop.waiting ? ` <span class="qz-chip bg-amber-100 text-amber-800">${shop.waiting}</span>` : ''}`], ['rewards', 'Rewards'], ['settings', 'Settings']];
    host.innerHTML = `
      <div class="grid gap-4 max-w-6xl">
        <div class="flex flex-wrap items-center gap-3">
          <div class="grow"><h2 class="text-lg font-black text-slate-800">${MARK} Rewards Shop</h2>
            <p class="text-xs font-bold text-slate-500">Students spend ${esc(shop.currency)} (earned with XP) on the rewards you set up here. Spending never lowers their level.</p></div>
          <span class="qz-chip ${shop.settings.shop_open ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}">${shop.settings.shop_open ? 'Shop open' : 'Shop closed'}</span>
        </div>
        <div class="flex gap-1.5 flex-wrap" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}" class="qz-btn ${tab === k ? 'qz-btn-primary' : 'qz-btn-plain'}">${l}</button>`).join('')}</div>
        <div data-pane></div>
      </div>`;
    host.querySelector('[role="tablist"]').addEventListener('click', e => {
      const b = e.target.closest('[data-tab]');
      if (b) { tab = b.dataset.tab; draw(); }
    });
    const pane = host.querySelector('[data-pane]');
    if (tab === 'orders') await ordersTab(pane);
    else if (tab === 'rewards') rewardsTab(pane);
    else settingsTab(pane);
    QZ.icons();
  }

  async function refreshShop() {
    shop = await api('get_shop');
    orders = null;
    await draw();
  }

  // ── Orders ────────────────────────────────────────────────────────────────

  const FILTERS = [['pending', 'Waiting'], ['fulfilled', 'Given'], ['rejected', 'Not approved'], ['cancelled', 'Cancelled'], ['', 'All']];

  async function ordersTab(pane) {
    pane.innerHTML = '<div class="py-10 text-center text-indigo-500"><span class="qz-spin"></span></div>';
    try { orders = await api('list_orders', { status: filter, q: search }); } catch (err) { pane.innerHTML = `<p class="py-10 text-center text-sm font-bold text-red-600">${esc(err.message)}</p>`; return; }
    if (!pane.isConnected) return;
    const list = orders.orders;
    const count = k => (k ? orders.counts[k] : Object.values(orders.counts).reduce((a, b) => a + b, 0));
    const actions = o => (o.status === 'pending'
      ? `<button type="button" class="qz-btn qz-btn-primary" style="min-height:34px" data-give="${o.id}">Give</button> <button type="button" class="qz-btn qz-btn-danger" style="min-height:34px" data-reject="${o.id}">Reject</button>`
      : (o.staff_note ? `<span class="text-[11px] font-semibold text-slate-500">${esc(o.staff_note)}</span>` : ''));
    const who = o => `${esc(o.student_name || o.student_id)}<span class="block text-[11px] font-semibold text-slate-400">${esc([o.class, o.section].filter(Boolean).join(' '))}${o.roll ? ' · Roll ' + esc(o.roll) : ''}</span>`;
    pane.innerHTML = `
      <div class="grid gap-3">
        <div class="flex flex-wrap gap-2 items-center">
          ${FILTERS.map(([k, l]) => `<button type="button" data-filter="${k}" class="qz-btn ${filter === k ? 'qz-btn-primary' : 'qz-btn-plain'}" style="min-height:36px">${l} <small>${count(k)}</small></button>`).join('')}
          <input type="search" class="qz-input" style="max-width:240px" data-search placeholder="Search name, reward or code" value="${esc(search)}">
          <button type="button" class="qz-btn qz-btn-plain" data-export ${list.length ? '' : 'disabled'}>Export CSV</button>
        </div>
        ${list.length ? `
        <ul class="md:hidden grid gap-2" data-phone>${list.map(o => `
          <li class="rounded-2xl border border-slate-200 bg-white p-3 grid gap-1.5">
            <div class="flex items-start gap-2"><span class="text-2xl" aria-hidden="true">${esc(o.item_icon)}</span><div class="grow min-w-0"><b class="text-sm text-slate-800 break-words">${esc(o.item_title)}</b><div class="text-xs font-bold text-slate-600">${who(o)}</div></div>${chip(STATUS, o.status)}</div>
            <div class="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500"><span>${MARK} ${num(o.price)}</span><span>${esc(when(o.created_at))}</span>${o.status === 'pending' ? `<span class="font-mono text-slate-800 bg-slate-100 rounded-lg px-2 py-0.5">${esc(o.code)}</span>` : ''}</div>
            <div class="flex flex-wrap gap-2">${actions(o)}</div>
          </li>`).join('')}</ul>
        <div class="max-md:hidden rounded-3xl border border-slate-200 bg-white overflow-x-auto" data-desk>
          <table class="w-full text-left text-sm"><thead><tr class="text-[10px] font-black uppercase tracking-widest text-slate-400">
            <th class="py-3 px-4">Student</th><th class="py-3 px-3">Reward</th><th class="py-3 px-3">Price</th><th class="py-3 px-3">Code</th><th class="py-3 px-3">Status</th><th class="py-3 px-3">When</th><th class="py-3 px-4">What to do</th></tr></thead>
            <tbody>${list.map(o => `<tr class="border-t border-slate-100 align-top">
              <td class="py-2 px-4 font-bold text-slate-800">${who(o)}</td>
              <td class="py-2 px-3 font-bold text-slate-700"><span aria-hidden="true">${esc(o.item_icon)}</span> ${esc(o.item_title)}<span class="block text-[11px] font-semibold text-slate-400">${esc(KIND[o.item_kind] || o.item_kind)}</span></td>
              <td class="py-2 px-3 font-black text-cyan-700">${MARK} ${num(o.price)}</td>
              <td class="py-2 px-3 font-mono font-black text-slate-800">${o.status === 'pending' ? esc(o.code) : ''}</td>
              <td class="py-2 px-3">${chip(STATUS, o.status)}</td>
              <td class="py-2 px-3 text-xs font-bold text-slate-500 whitespace-nowrap">${esc(when(o.created_at))}</td>
              <td class="py-2 px-4"><div class="flex flex-wrap gap-2 items-center">${actions(o)}</div></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="rounded-3xl border border-dashed border-slate-300 bg-white py-12 text-center text-sm font-bold text-slate-500">${filter === 'pending' ? 'Nothing is waiting. New orders appear here.' : 'No orders here.'}</div>`}
      </div>`;
    pane.addEventListener('click', onOrdersClick);
    const box = pane.querySelector('[data-search]');
    box.addEventListener('input', QZ.debounce ? QZ.debounce(() => { search = box.value; ordersTab(pane); }, 350) : () => { search = box.value; });
  }

  async function onOrdersClick(e) {
    const f = e.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; draw(); return; }
    if (e.target.closest('[data-export]')) { exportOrders(); return; }
    const give = e.target.closest('[data-give]');
    if (give) {
      const o = orders.orders.find(x => x.id === Number(give.dataset.give));
      if (!o || !await QZ.confirm(`Mark “${o.item_title}” as given to ${o.student_name || o.student_id}?`)) return;
      await QZ.busy(give, async () => { try { await api('settle_order', { order_id: o.id, to: 'fulfilled' }); QZ.toast('Marked as given.'); await refreshShop(); } catch (err) { QZ.fail(err); } });
      return;
    }
    const rej = e.target.closest('[data-reject]');
    if (rej) rejectModal(orders.orders.find(x => x.id === Number(rej.dataset.reject)));
  }

  function rejectModal(o) {
    if (!o) return;
    const modal = QZ.modal({
      id: 'rwRejectModal', title: 'Reject this order', size: 'sm',
      html: `<p class="text-sm font-bold text-slate-700 mb-2">${esc(o.student_name || o.student_id)} asked for “${esc(o.item_title)}”. Their ${MARK} ${num(o.price)} go back to them.</p>
        <label class="qz-label">Reason (the student will see this)</label><textarea class="qz-input" rows="3" maxlength="300" data-note placeholder="e.g. Seats are fixed this month"></textarea>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-danger" data-go>Reject and refund</button>',
    });
    modal.el.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      try {
        await api('settle_order', { order_id: o.id, to: 'rejected', note: modal.el.querySelector('[data-note]').value });
        modal.close();
        QZ.toast('Rejected. The Gyanix went back.');
        await refreshShop();
      } catch (err) { QZ.fail(err); }
    }));
  }

  function exportOrders() {
    const rows = [['Order', 'Student', 'Student ID', 'Class', 'Section', 'Roll', 'Reward', 'Price (Gyanix)', 'Status', 'Code', 'Ordered', 'Decided by', 'Note']]
      .concat(orders.orders.map(o => [o.id, o.student_name, o.student_id, o.class, o.section, o.roll, o.item_title, o.price, (STATUS[o.status] || [o.status])[0], o.code, o.created_at, o.decided_by_name, o.staff_note]));
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    QZ.download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `rewards-orders-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  // ── Rewards (the catalogue) ───────────────────────────────────────────────

  function stockText(it) { return it.stock === null ? 'No limit' : `${it.stock} left`; }
  function limitText(it) { return it.per_student ? (it.per_period === 'forever' ? `${it.per_student} each` : `${it.per_student} a ${it.per_period} each`) : 'No limit'; }
  function itemEffect(it) {
    if (it.effect && it.effect.title) return `Title “${esc(it.effect.title)}”`;
    if (it.effect && it.effect.frame) { const f = shop.frames.find(x => x.key === it.effect.frame); return `${esc(f ? f.label : it.effect.frame)} frame`; }
    return '';
  }

  function rewardsTab(pane) {
    const items = shop.items;
    const status = it => `<button type="button" data-toggle="${it.id}" class="qz-chip ${it.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}" aria-pressed="${it.active}" title="Switch ${it.active ? 'off' : 'on'}">${it.active ? 'On sale' : 'Off'}</button>`;
    const buttons = it => `<button type="button" class="qz-btn qz-btn-plain" style="min-height:34px" data-edit="${it.id}">Edit</button> <button type="button" class="qz-btn qz-btn-danger" style="min-height:34px" data-delete="${it.id}" ${it.sold ? 'disabled title="Students have bought this. Switch it off instead."' : ''}>Delete</button>`;
    pane.innerHTML = `
      <div class="grid gap-3">
        <div class="flex flex-wrap items-center gap-2"><button type="button" class="qz-btn qz-btn-primary" data-new>+ New reward</button>
          <span class="text-xs font-bold text-slate-500">Rewards that are off are hidden from students. Real items need your staff to hand them over: students show a code.</span></div>
        ${items.length ? `
        <ul class="md:hidden grid gap-2" data-phone>${items.map(it => `
          <li class="rounded-2xl border border-slate-200 bg-white p-3 grid gap-1.5 ${it.active ? '' : 'opacity-70'}">
            <div class="flex items-start gap-2"><span class="text-2xl" aria-hidden="true">${esc(it.icon)}</span><div class="grow min-w-0"><b class="text-sm text-slate-800 break-words">${esc(it.title)}</b><div class="text-xs font-bold text-slate-500">${esc(KIND[it.kind])}${itemEffect(it) ? ' · ' + itemEffect(it) : ''}</div></div>${status(it)}</div>
            <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs font-bold text-slate-600"><span class="text-cyan-700 font-black">${MARK} ${num(it.price)}</span><span>Stock: ${stockText(it)}</span><span>Limit: ${limitText(it)}</span><span>Bought: ${it.sold}</span></div>
            <div class="flex flex-wrap gap-2">${buttons(it)}</div>
          </li>`).join('')}</ul>
        <div class="max-md:hidden rounded-3xl border border-slate-200 bg-white overflow-x-auto" data-desk>
          <table class="w-full text-left text-sm"><thead><tr class="text-[10px] font-black uppercase tracking-widest text-slate-400">
            <th class="py-3 px-4">Reward</th><th class="py-3 px-3">Price</th><th class="py-3 px-3">Stock</th><th class="py-3 px-3">Each student</th><th class="py-3 px-3">Bought</th><th class="py-3 px-3">Status</th><th class="py-3 px-4"></th></tr></thead>
            <tbody>${items.map(it => `<tr class="border-t border-slate-100 align-top ${it.active ? '' : 'opacity-70'}">
              <td class="py-2 px-4"><span aria-hidden="true">${esc(it.icon)}</span> <b class="text-slate-800">${esc(it.title)}</b><span class="block text-[11px] font-semibold text-slate-400">${esc(KIND[it.kind])}${itemEffect(it) ? ' · ' + itemEffect(it) : ''}${it.classes.length ? ' · ' + esc(it.classes.join(', ')) : ''}</span></td>
              <td class="py-2 px-3 font-black text-cyan-700">${MARK} ${num(it.price)}</td>
              <td class="py-2 px-3 font-bold text-slate-600">${stockText(it)}</td>
              <td class="py-2 px-3 font-bold text-slate-600">${limitText(it)}</td>
              <td class="py-2 px-3 font-bold text-slate-600">${it.sold}${it.spent ? ` <small class="text-slate-400">(${MARK} ${num(it.spent)})</small>` : ''}</td>
              <td class="py-2 px-3">${status(it)}</td>
              <td class="py-2 px-4"><div class="flex flex-wrap gap-2">${buttons(it)}</div></td></tr>`).join('')}</tbody></table></div>`
    : '<div class="rounded-3xl border border-dashed border-slate-300 bg-white py-12 text-center text-sm font-bold text-slate-500">No rewards yet. Add the first one.</div>'}
      </div>`;
    pane.addEventListener('click', async e => {
      if (e.target.closest('[data-new]')) { editModal(null); return; }
      const ed = e.target.closest('[data-edit]');
      if (ed) { editModal(shop.items.find(x => x.id === Number(ed.dataset.edit))); return; }
      const tg = e.target.closest('[data-toggle]');
      if (tg) {
        const it = shop.items.find(x => x.id === Number(tg.dataset.toggle));
        await QZ.busy(tg, async () => { try { await api('set_item_active', { id: it.id, active: !it.active }); await refreshShop(); } catch (err) { QZ.fail(err); } });
        return;
      }
      const del = e.target.closest('[data-delete]');
      if (del && !del.disabled) {
        const it = shop.items.find(x => x.id === Number(del.dataset.delete));
        if (!await QZ.confirm(`Delete “${it.title}”? This cannot be undone.`)) return;
        await QZ.busy(del, async () => { try { await api('delete_item', { id: it.id }); QZ.toast('Deleted.'); await refreshShop(); } catch (err) { QZ.fail(err); } });
      }
    });
  }

  async function editModal(item) {
    if (!classes) {
      try { classes = ((await QZ.api('get_audience_options')).classes || []).map(c => c.name).filter(Boolean); } catch (_) { classes = []; }
    }
    const E = item ? {
      ...item, classes: [...(item.classes || [])], opens_at: toLocal(item.opens_at), closes_at: toLocal(item.closes_at),
      effect_title: (item.effect && item.effect.title) || '', effect_frame: (item.effect && item.effect.frame) || '',
    } : {
      title: '', description: '', icon: '🎁', kind: 'digital', price: 100, stock: null, per_student: 1, per_period: 'forever', needs_approval: false, classes: [], active: true,
      opens_at: '', closes_at: '', effect_title: '', effect_frame: 'gold',
    };
    const modal = QZ.modal({
      id: 'rwEditModal', title: item ? 'Edit reward' : 'New reward', size: 'lg', html: '<div data-form></div>',
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Save</button>',
    });
    const form = modal.body.querySelector('[data-form]');
    const draw = () => {
      form.innerHTML = `<div class="grid gap-4">
        <div class="grid sm:grid-cols-[1fr_auto] gap-3">
          <div><label class="qz-label">Reward name</label><input class="qz-input" data-f="title" maxlength="80" value="${esc(E.title)}" placeholder="e.g. Choose your seat"></div>
          <div><label class="qz-label">Price (${esc(shop.currency)})</label><input type="number" class="qz-input" style="max-width:140px" data-f="price" min="1" step="1" value="${esc(E.price)}"></div></div>
        <div><label class="qz-label">Short description (students see this)</label><input class="qz-input" data-f="description" maxlength="300" value="${esc(E.description)}"></div>
        <div><label class="qz-label">Picture (emoji)</label><div class="flex flex-wrap gap-1.5 items-center">${ICONS.map(i => `<button type="button" data-icon="${i}" class="w-10 h-10 rounded-xl border ${E.icon === i ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'} text-lg" aria-pressed="${E.icon === i}">${i}</button>`).join('')}<input class="qz-input" style="max-width:90px" data-f="icon" maxlength="8" value="${esc(E.icon)}" aria-label="Own emoji"></div></div>
        <div class="grid sm:grid-cols-2 gap-3">
          <div><label class="qz-label">What kind of reward</label><select class="qz-input" data-f="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${E.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <p class="text-[11px] font-semibold text-slate-500 mt-1">${{ digital: 'Switched on in the student’s Arena and profile. Given at once.', privilege: 'Something your school gives, like a seat or a lesson role. Staff hand it over.', item: 'A thing to collect from the school. Students show a code.' }[E.kind]}</p></div>
          ${E.kind === 'digital' ? `<div><label class="qz-label">What it gives</label>
            <select class="qz-input" data-f="effect_type"><option value="frame" ${E.effect_frame || !E.effect_title ? 'selected' : ''}>A coloured frame round the picture</option><option value="title" ${E.effect_title ? 'selected' : ''}>A title under the name</option></select>
            ${E.effect_title ? `<input class="qz-input mt-2" data-f="effect_title" maxlength="24" value="${esc(E.effect_title)}" placeholder="Title, e.g. Quiz Wizard">`
    : `<div class="flex flex-wrap gap-2 mt-2">${shop.frames.map(f => `<button type="button" data-frame="${f.key}" class="flex items-center gap-1.5 rounded-xl border px-2 py-1 text-xs font-bold ${E.effect_frame === f.key ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}" aria-pressed="${E.effect_frame === f.key}"><span class="inline-block w-4 h-4 rounded-full" style="background:${f.color}"></span>${esc(f.label)}</button>`).join('')}</div>`}</div>` : '<div></div>'}</div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label class="qz-label">Stock (empty = no limit)</label><input type="number" class="qz-input" data-f="stock" min="0" step="1" value="${E.stock === null ? '' : esc(E.stock)}"></div>
          <div><label class="qz-label">Each student can get</label><input type="number" class="qz-input" data-f="per_student" min="1" step="1" value="${E.per_student ? esc(E.per_student) : ''}" placeholder="no limit"></div>
          <div><label class="qz-label">…how often</label><select class="qz-input" data-f="per_period" ${E.per_student ? '' : 'disabled'}><option value="forever" ${E.per_period === 'forever' ? 'selected' : ''}>In total</option><option value="month" ${E.per_period === 'month' ? 'selected' : ''}>Each month</option><option value="week" ${E.per_period === 'week' ? 'selected' : ''}>Each week</option></select></div>
          <div class="flex items-end pb-1">${QZ.switchHtml('data-f="needs_approval"', E.needs_approval, 'Staff must approve')}</div></div>
        <div><label class="qz-label">Which classes (none chosen = every class)</label><div class="flex flex-wrap gap-1.5">${classes.map(c => `<button type="button" data-class="${esc(c)}" aria-pressed="${E.classes.includes(c)}" class="qz-btn ${E.classes.includes(c) ? 'qz-btn-primary' : 'qz-btn-plain'}" style="min-height:34px">${esc(c)}</button>`).join('') || '<span class="text-xs font-bold text-slate-400">No classes found.</span>'}</div></div>
        <div class="grid md:grid-cols-2 gap-3">
          <div><label class="qz-label">On sale from (optional)</label><input type="datetime-local" class="qz-input" data-f="opens_at" value="${E.opens_at}"></div>
          <div><label class="qz-label">On sale until (optional)</label><input type="datetime-local" class="qz-input" data-f="closes_at" value="${E.closes_at}"></div></div>
        <div>${QZ.switchHtml('data-f="active"', E.active, 'On sale (students can see it)')}</div>
      </div>`;
    };
    draw();
    form.addEventListener('input', e => {
      const f = e.target.dataset.f;
      if (!f) return;
      if (f === 'needs_approval' || f === 'active') E[f] = e.target.checked;
      else if (f === 'kind') { E.kind = e.target.value; draw(); }
      else if (f === 'effect_type') { if (e.target.value === 'title') { E.effect_title = E.effect_title || ' '; E.effect_frame = ''; } else { E.effect_title = ''; E.effect_frame = E.effect_frame || 'gold'; } draw(); }
      else if (f === 'per_student') { E.per_student = e.target.value; form.querySelector('[data-f="per_period"]').disabled = !e.target.value; }
      else E[f] = e.target.value;
    });
    form.addEventListener('click', e => {
      const ic = e.target.closest('[data-icon]');
      if (ic) { E.icon = ic.dataset.icon; draw(); return; }
      const fr = e.target.closest('[data-frame]');
      if (fr) { E.effect_frame = fr.dataset.frame; draw(); return; }
      const cl = e.target.closest('[data-class]');
      if (cl) { const c = cl.dataset.class; E.classes = E.classes.includes(c) ? E.classes.filter(x => x !== c) : [...E.classes, c]; draw(); }
    });
    modal.el.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      const effect = E.kind === 'digital' ? (E.effect_title && E.effect_title.trim() ? { title: E.effect_title } : { frame: E.effect_frame }) : {};
      try {
        await api('save_item', {
          id: item ? item.id : undefined, title: E.title, description: E.description, icon: E.icon, kind: E.kind, effect, price: E.price,
          stock: E.stock === '' ? null : E.stock, per_student: E.per_student === '' ? null : E.per_student, per_period: E.per_period,
          needs_approval: E.needs_approval, classes: E.classes, active: E.active, opens_at: fromLocal(E.opens_at), closes_at: fromLocal(E.closes_at),
        });
        modal.close();
        QZ.toast(item ? 'Saved.' : 'Reward added.');
        await refreshShop();
      } catch (err) { QZ.fail(err); }
    }));
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  function settingsTab(pane) {
    const s = shop.settings;
    pane.innerHTML = `
      <div class="rounded-3xl border border-slate-200 bg-white p-5 grid gap-4 max-w-2xl">
        <div>${QZ.switchHtml('data-open', s.shop_open, 'The shop is open')}
          <p class="text-xs font-semibold text-slate-500 mt-1">When closed, students can still see their balance and orders but cannot buy.</p></div>
        <div><label class="qz-label">Count ${esc(shop.currency)} from this date (optional)</label>
          <input type="datetime-local" class="qz-input" style="max-width:260px" data-from value="${toLocal(s.earn_from)}">
          <p class="text-xs font-semibold text-slate-500 mt-1">Empty means every XP a student has ever earned counts. Set a date to start everyone fresh from then.</p></div>
        <div><label class="qz-label">XP that make one ${esc(shop.currency)}</label>
          <input type="number" min="1" max="100000" step="1" inputmode="numeric" class="qz-input" style="max-width:140px" data-per value="${Number(s.xp_per_gyanix) || 100}">
          <p class="text-xs font-semibold text-slate-500 mt-1">With 100, a student with 250 XP has 2 ${esc(shop.currency)} (leftover XP wait until they make another whole one). Badge-star ${esc(shop.currency)} and prices are already in ${esc(shop.currency)}, so they are not divided.</p></div>
        <div><label class="qz-label">${esc(shop.currency)} paid for each badge star</label>
          <div class="grid gap-2" style="grid-template-columns:repeat(5,minmax(0,1fr));max-width:420px">${[1, 2, 3, 4, 5].map(n => `
            <label class="text-center text-xs font-extrabold text-slate-500"><span aria-hidden="true" class="block text-amber-500">${'★'.repeat(n)}</span>
              <input type="number" min="0" max="100000" step="1" inputmode="numeric" class="qz-input" style="padding-left:6px;padding-right:6px;text-align:center" data-star="${n - 1}" value="${Number((s.star_gyanix || [])[n - 1]) || 0}" aria-label="${esc(shop.currency)} for star ${n}"></label>`).join('')}</div>
          <p class="text-xs font-semibold text-slate-500 mt-1">Paid once for each star a student wins, on top of the XP that counts as ${esc(shop.currency)}. Stars won before the shop opened are paid the first time the student's balance is read after it opens.</p></div>
        <div class="flex justify-end"><button type="button" class="qz-btn qz-btn-primary" data-save>Save settings</button></div>
        <p class="text-xs font-semibold text-slate-500">How many XP each activity earns is set in Study Zone Settings → Points.</p>
      </div>`;
    pane.querySelector('[data-save]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      try {
        await api('save_settings', {
          shop_open: pane.querySelector('[data-open]').checked, earn_from: fromLocal(pane.querySelector('[data-from]').value),
          star_gyanix: [...pane.querySelectorAll('[data-star]')].map(i => Number(i.value)),
          xp_per_gyanix: Number(pane.querySelector('[data-per]').value),
        });
        QZ.toast('Saved.');
        await refreshShop();
      } catch (err) { QZ.fail(err); }
    }));
  }

  QZ.rewards = { mount };
})();
