// Server (VPS) status chip in the top bar, shown to Admins only.
// A coloured dot + disk % on phones; dot + "Server" + memory and disk on computers.
// Tap it for memory, swap, disk, load and uptime. Refreshes every 30 s while the
// page is visible. Plain script (not obfuscated); talks to /api/vps-status.
(function () {
  'use strict';
  if (window.CCPCVps) return;

  const EVERY = 30000;
  let data = null, level = 'ok', timer = 0, busy = false, pop = null, anchor = null, failed = '';

  const isAdmin = () => {
    const u = window.APP_USER;
    return !!(u && u.user_id && String(u.role || '').split(',').map(s => s.trim()).includes('Admin'));
  };
  const GB = 1024 * 1024 * 1024, MB = 1024 * 1024;
  const size = n => (n >= GB ? (n / GB).toFixed(1) + ' GB' : Math.round(n / MB) + ' MB');
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const rank = { ok: 0, warn: 1, crit: 2 };
  const worst = (a, b) => (rank[b] > rank[a] ? b : a);

  // Thresholds come from real experience on this server: builds fail silently once
  // the disk passes about 93%, and heavy swapping starts when free RAM runs out.
  function judge(d) {
    const out = { disk: 'ok', ram: 'ok', swap: 'ok', load: 'ok', notes: [] };
    if (d.disk) {
      const p = pct(d.disk.used, d.disk.total);
      if (p >= 93) { out.disk = 'crit'; out.notes.push('Disk is almost full. New builds can fail silently.'); }
      else if (p >= 88) { out.disk = 'warn'; out.notes.push('Disk is getting full. Avoid running two builds at once.'); }
    }
    const m = d.memory, free = m.total ? m.available / m.total : 1;
    if (free < 0.08) { out.ram = 'crit'; out.notes.push('Very little free memory left.'); }
    else if (free < 0.18) { out.ram = 'warn'; out.notes.push('Memory is tight.'); }
    if (m.swap_total) {
      const s = m.swap_used / m.swap_total;
      if (s >= 0.9) { out.swap = 'crit'; out.notes.push('Swap is nearly full.'); }
      else if (s >= 0.75) { out.swap = 'warn'; out.notes.push('Swap is heavily used.'); }
    }
    const per = d.load.one / d.load.cpus;
    if (per >= 3) { out.load = 'crit'; out.notes.push('The server is overloaded right now.'); }
    else if (per >= 1.5) { out.load = 'warn'; out.notes.push('The server is busy right now.'); }
    out.all = ['disk', 'ram', 'swap', 'load'].reduce((a, k) => worst(a, out[k]), 'ok');
    return out;
  }

  const COLORS = { ok: '#16a34a', warn: '#f59e0b', crit: '#dc2626', off: '#94a3b8' };

  const CSS = `
    .vps-chip{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 9px;border-radius:99px;border:1px solid #e2e8f0;background:#f1f5f9;
      color:#475569;font-family:inherit;font-weight:800;font-size:10px;line-height:1;letter-spacing:.02em;white-space:nowrap;cursor:pointer;font-variant-numeric:tabular-nums;flex:none}
    .vps-chip:hover{background:#eff6ff;color:#2563eb}
    .vps-chip .vps-dot{width:9px;height:9px;border-radius:50%;flex:none;box-shadow:0 0 0 3px rgba(148,163,184,.25)}
    .vps-chip.ok .vps-dot{box-shadow:0 0 0 3px rgba(22,163,74,.2)}
    .vps-chip.warn .vps-dot{box-shadow:0 0 0 3px rgba(245,158,11,.28)}
    .vps-chip.crit .vps-dot{box-shadow:0 0 0 3px rgba(220,38,38,.28);animation:vpsPulse 1.4s ease-in-out infinite}
    .vps-chip .vps-full{display:inline}.vps-chip .vps-mini{display:none}
    .vps-chip.phone{height:28px;padding:0 8px;background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.2);color:#fff}
    .vps-chip.phone .vps-full{display:none}.vps-chip.phone .vps-mini{display:inline}
    @media (max-width:767px){.vps-chip:not(.phone){display:none}}
    @keyframes vpsPulse{50%{transform:scale(1.25)}}
    @media (prefers-reduced-motion:reduce){.vps-chip.crit .vps-dot{animation:none}}
    .vps-pop{position:fixed;z-index:2147483000;width:min(320px,calc(100vw - 16px));background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:14px;
      box-shadow:0 18px 50px rgba(15,23,42,.28);padding:12px 14px;font:600 12px/1.4 system-ui,-apple-system,Segoe UI,sans-serif}
    .vps-pop h4{margin:0 0 8px;font-size:12px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;color:#334155;display:flex;align-items:center;gap:8px;justify-content:space-between}
    .vps-pop .vps-x{border:0;background:#f1f5f9;border-radius:8px;width:26px;height:26px;cursor:pointer;color:#475569;font-size:14px;line-height:1}
    .vps-row{display:grid;grid-template-columns:auto 1fr auto;gap:4px 8px;align-items:center;margin:7px 0}
    .vps-row b{font-weight:800;color:#334155}.vps-row span{color:#475569;text-align:right;font-variant-numeric:tabular-nums}
    .vps-who{list-style:none;margin:0 0 4px;padding:4px 8px;max-height:150px;overflow-y:auto;background:#f8fafc;border-radius:10px}
    .vps-who li{display:flex;justify-content:space-between;gap:10px;padding:3px 0}
    .vps-who li b{font-weight:700;color:#0f172a;min-width:0;overflow-wrap:anywhere}.vps-who li small{color:#64748b;text-align:right;font-size:11px}
    .vps-who .vps-name{border:0;background:none;padding:2px 0;margin:0;font:inherit;font-weight:700;color:#2563eb;text-align:left;cursor:pointer;min-width:0;overflow-wrap:anywhere}
    .vps-who .vps-name:hover{text-decoration:underline}
    @media (max-width:767px){.vps-who li{align-items:center}.vps-who .vps-name{min-height:36px}}
    .vps-who-more{margin:0 0 4px;color:#64748b;font-size:11px}
    .vps-bar{grid-column:1 / -1;height:7px;border-radius:99px;background:#e2e8f0;overflow:hidden}
    .vps-bar i{display:block;height:100%;border-radius:99px}
    .vps-note{margin:8px 0 0;padding:8px 10px;border-radius:10px;background:#fef3c7;color:#78350f;font-weight:700}
    .vps-note.crit{background:#fee2e2;color:#7f1d1d}.vps-note.ok{background:#dcfce7;color:#14532d}
    .vps-foot{margin-top:8px;display:flex;justify-content:space-between;align-items:center;color:#64748b;font-size:11px}
    .vps-foot button{border:0;background:#eff6ff;color:#2563eb;font-weight:800;border-radius:8px;padding:5px 10px;cursor:pointer;font-size:11px}
  `;

  function ensureCss() {
    if (document.getElementById('vps-css')) return;
    const s = document.createElement('style');
    s.id = 'vps-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function chipHtml(phone) {
    const j = data ? judge(data) : null;
    const c = failed || !data ? 'off' : j.all;
    const disk = data && data.disk ? pct(data.disk.used, data.disk.total) + '%' : '--';
    const g1 = n => (n / GB).toFixed(1);
    const ram = data ? `${g1(data.memory.used)}/${g1(data.memory.total)}G` : '--';
    const diskFree = data && data.disk ? `${g1(data.disk.free)}G free` : '--';
    const o = data && data.online, st = o && o.staff != null ? o.staff : null, sd = o && o.students != null ? o.students : null;
    const on = st == null && sd == null ? null : (st || 0) + (sd || 0);
    const onTxt = on == null ? '' : `<b style="color:#16a34a">${st == null ? '' : st + ' staff'}${st != null && sd != null ? ' + ' : ''}${sd == null ? '' : sd + (sd === 1 ? ' student' : ' students')} online</b> <span style="opacity:.45;font-weight:600">&nbsp;&bull;&nbsp;</span> `;
    const full = failed ? 'Server offline?' : `${onTxt}RAM ${ram} <span style="opacity:.45;font-weight:600">&nbsp;&bull;&nbsp;</span> Disk ${diskFree}`;
    const mini = failed ? '!' : (on == null ? disk : `${st == null || sd == null ? on : st + '+' + sd} on · ${disk}`);
    return { cls: 'vps-chip ' + (phone ? 'phone ' : '') + c, html: `<span class="vps-dot" style="background:${COLORS[c]}"></span><span class="vps-full">${full}</span><span class="vps-mini">${mini}</span>`, title: failed || (j ? 'Server status: ' + (c === 'ok' ? 'healthy' : c === 'warn' ? 'watch' : 'critical') : 'Server status') };
  }

  function paint() {
    document.querySelectorAll('.vps-chip').forEach(el => {
      const h = chipHtml(el.classList.contains('phone'));
      el.className = h.cls;
      el.innerHTML = h.html;
      el.title = h.title;
      el.setAttribute('aria-label', h.title + '. Tap for details.');
    });
    if (pop) drawPop();
  }

  function mount() {
    ensureCss();
    // computer bar: left of the XP badge; phone bar: left of the XP badge too
    [['xpCounterSlot', false], ['xpCounterSlotPhone', true]].forEach(([id, phone]) => {
      const slot = document.getElementById(id);
      if (!slot || !slot.parentNode) return;
      const key = 'vpsChip' + (phone ? 'P' : 'D');
      if (slot.parentNode.querySelector('[data-vps="' + key + '"]')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-vps', key);
      b.setAttribute('aria-haspopup', 'dialog');
      b.addEventListener('click', ev => { ev.stopPropagation(); toggle(b); });
      slot.parentNode.insertBefore(b, slot);
      const h = chipHtml(phone);
      b.className = h.cls; b.innerHTML = h.html; b.title = h.title;
    });
  }

  function unmount() {
    document.querySelectorAll('.vps-chip').forEach(el => el.remove());
    closePop();
    data = null; failed = '';
  }

  async function load() {
    if (busy || !isAdmin() || document.hidden) return;
    busy = true;
    try {
      const res = await fetch('/api/vps-status', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: String(window.APP_USER.user_id), names: !!pop }), cache: 'no-store',
      });
      const j = await res.json().catch(() => ({}));
      if (j && j.result === 'success') { data = j; failed = ''; }
      else failed = (j && j.message) || 'No answer from the server.';
    } catch (_) { failed = 'Could not reach the server.'; }
    busy = false;
    paint();
  }

  function row(label, used, total, text, lvl) {
    return `<div class="vps-row"><b>${label}</b><span></span><span>${text}</span>${total ? `<div class="vps-bar"><i style="width:${Math.min(100, pct(used, total))}%;background:${COLORS[lvl]}"></i></div>` : ''}</div>`;
  }

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // One "online" block: the count, then a line per person (names arrive only while the box is open).
  function who(label, count, list) {
    if (count == null) return '';
    const names = !count ? '' : !list ? '<p class="vps-who-more">Loading names…</p>'
      : `<ul class="vps-who">${list.map(p => `<li>${p.id ? `<button type="button" class="vps-name" data-person="${esc(p.id)}" title="Open profile">${esc(p.name)}</button>` : `<b>${esc(p.name)}</b>`}<small>${esc(p.info)}</small></li>`).join('')}</ul>${count > list.length ? `<p class="vps-who-more">and ${count - list.length} more</p>` : ''}`;
    return `<div class="vps-row"><b>${label}</b><span></span><span>${count}</span></div>${names}`;
  }

  function drawPop() {
    if (!pop) return;
    if (!data) { pop.innerHTML = `<h4>Server status<button class="vps-x" aria-label="Close">✕</button></h4><p style="margin:6px 0">${failed || 'Loading…'}</p>`; wire(); return; }
    const j = judge(data), m = data.memory, d = data.disk, l = data.load;
    const up = Math.floor(data.uptime / 86400), uh = Math.floor((data.uptime % 86400) / 3600);
    const note = failed ? `<p class="vps-note crit">${failed}</p>` : j.notes.length ? `<p class="vps-note ${j.all === 'crit' ? 'crit' : ''}">${j.notes.join(' ')}</p>` : '<p class="vps-note ok">Everything looks healthy.</p>';
    const ago = Math.max(0, Math.round((Date.now() - data.at) / 1000));
    pop.innerHTML = `<h4>Server status<button class="vps-x" aria-label="Close">✕</button></h4>
      ${row('Memory', m.used, m.total, `${size(m.used)} of ${size(m.total)} used`, j.ram)}
      ${m.swap_total ? row('Swap', m.swap_used, m.swap_total, `${size(m.swap_used)} of ${size(m.swap_total)}`, j.swap) : ''}
      ${d ? row('Disk', d.used, d.total, `${size(d.used)} of ${size(d.total)} · ${size(d.free)} free`, j.disk) : ''}
      ${who('Staff online', data.online && data.online.staff, data.online && data.online.staff_list)}
      ${who('Students online', data.online && data.online.students, data.online && data.online.student_list)}
      <div class="vps-row"><b>Load</b><span></span><span>${l.one.toFixed(2)} · ${l.five.toFixed(2)} · ${l.fifteen.toFixed(2)} (${l.cpus} CPUs)</span></div>
      <div class="vps-row"><b>Up for</b><span></span><span>${up} days ${uh} h</span></div>
      ${note}
      <div class="vps-foot"><span>Updated ${ago < 5 ? 'just now' : ago + ' s ago'}</span><button type="button" class="vps-refresh">Refresh</button></div>`;
    wire();
  }

  function wire() {
    const x = pop.querySelector('.vps-x'); if (x) x.onclick = closePop;
    // a name opens that person's newsfeed profile (students are 'student:<id>' there)
    pop.querySelectorAll('.vps-name').forEach(n => { n.onclick = () => {
      closePop();
      window._feedOpenArg = n.dataset.person;
      window.loadNewsfeedView(null, 'user');
    }; });
    const r = pop.querySelector('.vps-refresh'); if (r) r.onclick = () => { busy = false; load(); };
  }

  function place() {
    if (!pop || !anchor) return;
    const a = anchor.getBoundingClientRect(), pw = pop.offsetWidth;
    let left = Math.min(Math.max(8, a.right - pw), window.innerWidth - pw - 8);
    pop.style.left = left + 'px';
    pop.style.top = Math.min(a.bottom + 8, window.innerHeight - 80) + 'px';
    pop.style.maxHeight = Math.max(160, window.innerHeight - a.bottom - 16) + 'px';
    pop.style.overflowY = 'auto';
  }

  function toggle(btn) {
    if (pop) { closePop(); return; }
    anchor = btn;
    pop = document.createElement('div');
    pop.className = 'vps-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Server status');
    document.body.appendChild(pop);
    drawPop(); place();
    busy = false; load();
    setTimeout(() => document.addEventListener('click', outside), 0);
    window.addEventListener('resize', place);
  }
  function outside(ev) { if (pop && !pop.contains(ev.target)) closePop(); }
  function closePop() {
    if (pop) pop.remove();
    pop = null; anchor = null;
    document.removeEventListener('click', outside);
    window.removeEventListener('resize', place);
  }

  // Watch for sign-in / sign-out: the portal sets APP_USER when someone signs in.
  setInterval(() => {
    const on = isAdmin();
    const has = !!document.querySelector('.vps-chip');
    if (on && !has) { mount(); if (document.querySelector('.vps-chip')) { load(); clearInterval(timer); timer = setInterval(load, EVERY); } }
    else if (!on && has) { unmount(); clearInterval(timer); timer = 0; }
  }, 1500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

  window.CCPCVps = { refresh: () => { busy = false; return load(); } };
})();
