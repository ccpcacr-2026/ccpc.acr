/* Marks Entry — the sidebar page where a teacher fills in the marks of a subject.
 *
 * One sheet = one subject in one section, every open part (CT, CQ, MCQ ...) a column.
 * Desktop gets a spreadsheet-like grid. A phone gets one part at a time, one student
 * at a time, with a Next button that goes to the next student of the same part.
 *
 * Loaded on demand by _src/app.js (loadMarksEntryView); everything it needs from the
 * portal comes through the `bridge` it is opened with:
 *   api(action, payload)   -> Promise of the server's JSON
 *   toast(text, 'error')   -> small message
 *   avatar(name, photo, 'w-8 h-8') -> html
 *   confirm(text)          -> Promise<true> when accepted
 *   userId                 -> the signed-in account (keeps drafts apart per person)
 *
 * The look (colours, text size) is a theme chosen in the "Look" box: one for the whole
 * school (Admin), or just for this device.
 */
(function () {
  'use strict';
  if (window.CCPC_MARKS) return;

  // ── themes ────────────────────────────────────────────────────────────
  const BASE = { head: '#1e293b', headT: '#ffffff', row: '#ffffff', stripe: '#f1f5f9', input: '#ffffff', inputT: '#0f172a', bd: '#cbd5e1', focus: '#2563eb', low: '#fef3c7', lowT: '#92400e', bad: '#fee2e2', badT: '#b91c1c', ok: '#dcfce7', okT: '#166534', t: '#0f172a', muted: '#64748b', bg: '#ffffff', fs: '14px', rh: '38px' };
  const THEMES = {
    classic:  { label: 'Classic',        note: 'Slate header, white rows', v: {} },
    contrast: { label: 'High contrast',  note: 'Black on white, strong lines', v: { head: '#000000', stripe: '#ffffff', bd: '#000000', focus: '#d97706', low: '#fde68a', lowT: '#000000', bad: '#fecaca', badT: '#7f1d1d', muted: '#1f2937' } },
    paper:    { label: 'Warm paper',     note: 'Easy on the eyes', v: { head: '#7c2d12', row: '#fffbf2', stripe: '#fdf2dc', input: '#fffdf7', bd: '#e7d5b3', focus: '#c2410c', bg: '#fffbf2', t: '#3b2a14', inputT: '#3b2a14', muted: '#8a6d3b' } },
    mint:     { label: 'Mint',           note: 'Green header, light stripes', v: { head: '#065f46', stripe: '#ecfdf5', bd: '#a7f3d0', focus: '#059669' } },
    night:    { label: 'Night',          note: 'Dark, for low light', v: { head: '#0b1220', headT: '#e2e8f0', row: '#111c33', stripe: '#16233f', input: '#0b1426', inputT: '#f1f5f9', bd: '#334155', focus: '#38bdf8', low: '#422006', lowT: '#fcd34d', bad: '#450a0a', badT: '#fca5a5', ok: '#052e16', okT: '#86efac', t: '#e2e8f0', muted: '#94a3b8', bg: '#0f172a' } },
    large:    { label: 'Large print',    note: 'Bigger numbers, taller rows', v: { fs: '18px', rh: '50px', focus: '#1d4ed8' } },
    cvd:      { label: 'Colour-blind safe', note: 'Blue and orange only', v: { head: '#1e3a8a', stripe: '#eff6ff', bd: '#bfdbfe', focus: '#ea580c', low: '#ffedd5', lowT: '#9a3412', bad: '#fed7aa', badT: '#7c2d12', ok: '#dbeafe', okT: '#1e3a8a' } },
    custom:   { label: 'My colours',     note: 'Pick your own below', v: {} },
  };
  const KEYS = [['head', 'Header'], ['stripe', 'Alternate rows'], ['input', 'Number boxes'], ['focus', 'Highlight'], ['text', 'Text']];

  function themeVars(id, custom) {
    const t = THEMES[id] || THEMES.classic;
    const v = Object.assign({}, BASE, t.v);
    if (id === 'custom' && custom) {
      if (custom.head) v.head = custom.head;
      if (custom.stripe) v.stripe = custom.stripe;
      if (custom.input) v.input = custom.input;
      if (custom.focus) v.focus = custom.focus;
      if (custom.text) { v.t = custom.text; v.inputT = custom.text; }
    }
    return v;
  }
  function themeStyle(id, custom) {
    const v = themeVars(id, custom);
    return `--mk-head:${v.head};--mk-head-t:${v.headT};--mk-row:${v.row};--mk-stripe:${v.stripe};--mk-in:${v.input};--mk-in-t:${v.inputT};--mk-bd:${v.bd};--mk-focus:${v.focus};--mk-low:${v.low};--mk-low-t:${v.lowT};--mk-bad:${v.bad};--mk-bad-t:${v.badT};--mk-ok:${v.ok};--mk-ok-t:${v.okT};--mk-t:${v.t};--mk-muted:${v.muted};--mk-bg:${v.bg};--mk-fs:${v.fs};--mk-rh:${v.rh};`;
  }

  const STYLES = `
.mk-root{background:var(--mk-bg);color:var(--mk-t);border-radius:18px;padding:16px;font-size:var(--mk-fs);min-height:60vh}
.mk-root *{box-sizing:border-box}
.mk-h{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:14px}
.mk-h h2{font-size:22px;font-weight:900;margin:0;letter-spacing:-.01em}
.mk-sub{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--mk-muted)}
.mk-sp{flex:1}
.mk-btn{border:1px solid var(--mk-bd);background:var(--mk-row);color:var(--mk-t);border-radius:12px;padding:9px 14px;font-weight:800;font-size:12px;cursor:pointer;min-height:40px;display:inline-flex;align-items:center;gap:6px}
.mk-btn:hover{border-color:var(--mk-focus)}
.mk-btn.pri{background:var(--mk-focus);border-color:var(--mk-focus);color:#fff}
.mk-btn:disabled{opacity:.5;cursor:default}
.mk-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}
.mk-chip{border:1px solid var(--mk-bd);background:var(--mk-row);color:var(--mk-t);border-radius:999px;padding:6px 12px;font-size:12px;font-weight:800;cursor:pointer}
.mk-chip.on{background:var(--mk-focus);border-color:var(--mk-focus);color:#fff}
.mk-find{border:1px solid var(--mk-bd);background:var(--mk-in);color:var(--mk-in-t);border-radius:12px;padding:9px 12px;font-size:13px;font-weight:700;min-width:220px;min-height:40px}
.mk-sum{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.mk-pill{border-radius:999px;padding:5px 12px;font-size:12px;font-weight:800;background:var(--mk-stripe);color:var(--mk-t)}
.mk-pill.ok{background:var(--mk-ok);color:var(--mk-ok-t)}.mk-pill.mid{background:var(--mk-low);color:var(--mk-low-t)}
.mk-ex{margin:0 0 20px}
.mk-ex>h3{font-size:14px;font-weight:900;margin:0 0 8px}
.mk-ex>h3 span{color:var(--mk-muted);font-weight:700}
.mk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px}
.mk-row{display:block;width:100%;text-align:left;border:1px solid var(--mk-bd);background:var(--mk-row);color:var(--mk-t);border-radius:16px;padding:12px 14px;cursor:pointer;font:inherit}
.mk-row:hover{border-color:var(--mk-focus)}
.mk-row.done{background:var(--mk-ok);border-color:transparent}
.mk-row .a{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.mk-row .a b{font-size:15px;font-weight:900}
.mk-row .a span{font-size:12px;font-weight:900;color:var(--mk-muted)}
.mk-row .p{font-size:12px;font-weight:700;color:var(--mk-muted);margin:4px 0 8px}
.mk-bar{height:8px;background:var(--mk-stripe);border-radius:99px;overflow:hidden}
.mk-bar i{display:block;height:100%;background:var(--mk-focus);border-radius:99px}
.mk-row.done .mk-bar i{background:var(--mk-ok-t)}
.mk-row .g{display:flex;justify-content:space-between;margin-top:8px;font-size:12px;font-weight:900}
.mk-row .g em{font-style:normal;color:var(--mk-focus)}
.mk-note{background:var(--mk-low);color:var(--mk-low-t);border-radius:12px;padding:10px 14px;font-weight:800;font-size:13px;margin:0 0 12px}
.mk-empty{padding:30px 10px;text-align:center;color:var(--mk-muted);font-weight:800}
/* desktop sheet */
.mk-top{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:12px}
.mk-top h2{font-size:19px;font-weight:900;margin:0}
.mk-state{font-size:12px;font-weight:800;color:var(--mk-muted)}
.mk-state.bad{color:var(--mk-bad-t)}.mk-state.ok{color:var(--mk-ok-t)}
.mk-tw{overflow:auto;border:1px solid var(--mk-bd);border-radius:14px;max-height:calc(100vh - 290px);background:var(--mk-row)}
.mk-t{border-collapse:separate;border-spacing:0;width:100%;min-width:520px}
.mk-t th{position:sticky;top:0;z-index:2;background:var(--mk-head);color:var(--mk-head-t);text-align:center;padding:9px 10px;font-size:12px;font-weight:900;white-space:nowrap}
.mk-t th small{display:block;font-size:10px;font-weight:700;opacity:.8}
.mk-t th.l,.mk-t td.l{text-align:left}
.mk-t td{padding:3px 10px;border-bottom:1px solid var(--mk-bd);height:var(--mk-rh);text-align:center;font-weight:700}
.mk-t tr:nth-child(even) td{background:var(--mk-stripe)}
.mk-t tr:nth-child(odd) td{background:var(--mk-row)}
.mk-t .nm{display:flex;align-items:center;gap:8px;text-align:left;min-width:170px}
.mk-t td.l,.mk-t th.l{width:99%}
.mk-t th:not(.l),.mk-t td:not(.l){width:1%;white-space:nowrap}
.mk-t td:not(.l){padding-left:22px;padding-right:22px}
.mk-t .rl{width:52px;font-weight:900;color:var(--mk-muted)}
.mk-in{width:84px;border:2px solid var(--mk-bd);background:var(--mk-in);color:var(--mk-in-t);border-radius:10px;padding:5px 8px;text-align:center;font:inherit;font-weight:900;height:calc(var(--mk-rh) - 8px)}
.mk-in[type=number],.mk-big{-moz-appearance:textfield;appearance:textfield}
.mk-in[type=number]::-webkit-outer-spin-button,.mk-in[type=number]::-webkit-inner-spin-button,.mk-big::-webkit-outer-spin-button,.mk-big::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.mk-in:focus{outline:none;border-color:var(--mk-focus);box-shadow:0 0 0 3px color-mix(in srgb,var(--mk-focus) 30%,transparent)}
.mk-in.bad,.mk-in.refused{background:var(--mk-bad);color:var(--mk-bad-t);border-color:var(--mk-bad-t)}
.mk-in.low{background:var(--mk-low);color:var(--mk-low-t)}
.mk-in.dirty{border-color:var(--mk-focus)}
.mk-tot{font-weight:900}
.mk-foot{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}
.mk-st{border:1px solid var(--mk-bd);background:var(--mk-row);border-radius:12px;padding:8px 12px;font-size:12px;font-weight:700;color:var(--mk-muted)}
.mk-st b{color:var(--mk-t);font-weight:900}
/* phone */
.mk-m{max-width:520px;margin:0 auto}
.mk-m-top{display:flex;align-items:center;gap:8px;margin-bottom:10px}
.mk-m-top h2{font-size:16px;font-weight:900;margin:0;flex:1;line-height:1.2}
.mk-tabs{display:flex;gap:6px;margin-bottom:10px}
.mk-tab{flex:1;border:2px solid var(--mk-bd);background:var(--mk-row);color:var(--mk-t);border-radius:14px;padding:8px 4px;font:inherit;font-weight:900;font-size:13px;cursor:pointer;text-align:center;min-height:52px}
.mk-tab small{display:block;font-size:11px;font-weight:700;color:var(--mk-muted)}
.mk-tab.on{border-color:var(--mk-focus);background:var(--mk-focus);color:#fff}.mk-tab.on small{color:#fff;opacity:.85}
.mk-card{border:1px solid var(--mk-bd);background:var(--mk-row);border-radius:20px;padding:18px 16px;text-align:center}
.mk-card .cnt{font-size:12px;font-weight:800;color:var(--mk-muted)}
.mk-card .rl{font-size:40px;font-weight:900;line-height:1.1;margin:6px 0 2px}
.mk-card .nm{font-size:17px;font-weight:900;margin-bottom:12px}
.mk-card .av{display:flex;justify-content:center;margin:6px 0}
.mk-big{width:100%;max-width:240px;border:3px solid var(--mk-bd);background:var(--mk-in);color:var(--mk-in-t);border-radius:18px;font:inherit;font-size:44px;font-weight:900;text-align:center;padding:10px;height:84px}
.mk-big:focus{outline:none;border-color:var(--mk-focus)}
.mk-big.bad{background:var(--mk-bad);color:var(--mk-bad-t);border-color:var(--mk-bad-t)}
.mk-hint{font-size:13px;font-weight:800;color:var(--mk-muted);margin-top:8px;min-height:20px}
.mk-hint.bad{color:var(--mk-bad-t)}
.mk-nav{display:flex;gap:10px;margin-top:12px}
.mk-nav .mk-btn{flex:1;justify-content:center;min-height:58px;font-size:16px;border-radius:16px}
.mk-nav .mk-btn.nx{flex:2}
.mk-prog{height:8px;background:var(--mk-stripe);border-radius:99px;overflow:hidden;margin-bottom:10px}
.mk-prog i{display:block;height:100%;background:var(--mk-focus)}
.mk-lst{margin-top:12px;border:1px solid var(--mk-bd);border-radius:16px;overflow:hidden;background:var(--mk-row)}
.mk-li{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:1px solid var(--mk-bd);width:100%;background:transparent;border-left:0;border-right:0;border-top:0;color:var(--mk-t);font:inherit;text-align:left;cursor:pointer;min-height:48px}
.mk-li:last-child{border-bottom:0}.mk-li.cur{background:var(--mk-stripe)}
.mk-li b{width:34px;color:var(--mk-muted);font-weight:900}.mk-li span{flex:1;font-weight:800}.mk-li i{font-style:normal;font-weight:900;min-width:44px;text-align:right}
.mk-li i.empty{color:var(--mk-muted);font-weight:700}
.mk-m-actions{display:flex;gap:8px;margin-top:10px}
.mk-m-actions .mk-btn{flex:1;justify-content:center}
/* look box */
.mk-ov{position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center;padding:0}
@media(min-width:761px){.mk-ov{align-items:center;padding:20px}}
.mk-box{background:#fff;color:#0f172a;width:100%;max-width:640px;max-height:92vh;overflow:auto;border-radius:22px 22px 0 0;padding:20px}
@media(min-width:761px){.mk-box{border-radius:22px}}
.mk-box h3{margin:0 0 4px;font-size:18px;font-weight:900}
.mk-box p{margin:0 0 14px;font-size:12px;font-weight:700;color:#64748b}
.mk-sw{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-bottom:14px}
.mk-swb{border:3px solid #e2e8f0;border-radius:16px;padding:8px;background:#fff;cursor:pointer;text-align:left;font:inherit;color:#0f172a}
.mk-swb.on{border-color:#2563eb}
.mk-swb .pv{border-radius:10px;overflow:hidden;border:1px solid rgba(0,0,0,.12);margin-bottom:6px}
.mk-swb .pv div{height:16px}.mk-swb .pv .in{height:20px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900}
.mk-swb b{display:block;font-size:13px;font-weight:900}.mk-swb small{font-size:11px;font-weight:700;color:#64748b}
.mk-cust{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-bottom:14px}
.mk-cust label{font-size:11px;font-weight:800;color:#475569;display:flex;flex-direction:column;gap:4px}
.mk-cust input{width:100%;height:42px;border:1px solid #cbd5e1;border-radius:10px;padding:2px;background:#fff}
.mk-tg{display:flex;gap:10px;align-items:flex-start;padding:12px;background:#f1f5f9;border-radius:14px;margin-bottom:14px;font-size:13px;font-weight:800}
.mk-tg input{width:22px;height:22px;margin-top:1px;flex:none}
.mk-tg small{display:block;font-weight:700;color:#64748b;font-size:12px;margin-top:2px}
.mk-bt{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.mk-bt .mk-btn{background:#fff;color:#0f172a;border-color:#cbd5e1}.mk-bt .mk-btn.pri{background:#2563eb;color:#fff;border-color:#2563eb}
`;

  // ── small helpers ─────────────────────────────────────────────────────
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BN = '০১২৩৪৫৬৭৮৯';
  const ascii = s => String(s == null ? '' : s).replace(/[০-৯]/g, d => String(BN.indexOf(d))).replace(/[,،]/g, '.').replace(/\s+/g, '');
  const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
  // Touch screens (phones, tablets) get a real number field, so the keyboard is always the number pad; a mouse and keyboard keep a plain box so the arrow keys move between cells.
  const touchy = () => isMobile() || window.matchMedia('(pointer: coarse)').matches;
  const numAttrs = () => (touchy() ? 'type="number" inputmode="decimal" step="any" min="0" enterkeyhint="next"' : 'inputmode="decimal"');
  const num = v => { const n = Number(v); return v === '' || v == null || !isFinite(n) ? null : n; };
  const fmt = n => (n == null ? '' : String(Math.round(n * 100) / 100));
  const kk = (sid, pid) => sid + '|' + pid;

  let S = null;       // everything about the page that is open
  let cssDone = false;

  function injectCss() {
    if (cssDone) return;
    const st = document.createElement('style');
    st.id = 'mkCss';
    st.textContent = STYLES;
    document.head.appendChild(st);
    cssDone = true;
  }

  // ── theme (school-wide, with a per-device override) ───────────────────
  const PERSONAL = 'ccpcMarksLook';
  function personalLook() { try { return JSON.parse(localStorage.getItem(PERSONAL) || 'null'); } catch (e) { return null; } }
  function effectiveLook() {
    const mine = personalLook();
    if (mine && THEMES[mine.theme]) return { theme: mine.theme, custom: mine.custom || null, mine: true };
    const s = (S && S.data && S.data.settings) || {};
    return { theme: THEMES[s.theme] ? s.theme : 'classic', custom: s.custom || null, mine: false };
  }
  function applyLook() {
    const root = S && S.host.querySelector('.mk-root');
    if (!root) return;
    const l = effectiveLook();
    root.setAttribute('style', themeStyle(l.theme, l.custom));
  }

  // ── open ──────────────────────────────────────────────────────────────
  async function open(host, bridge, startTab) {
    injectCss();
    S = { host, B: bridge, data: null, sheet: null, edits: new Map(), refused: new Map(), filter: '', examChip: '', classChip: null, saving: false, timer: null, mPart: 0, mIdx: 0, mList: false, mode: '' };
    host.innerHTML = '<div class="mk-root"><p class="mk-empty">Loading your marks sheets…</p></div>';
    applyLook();
    bindOnce(host);
    await loadHome();
    if (startTab && startTab !== 'sheets' && S.data && S.data.can_setup) await gotoTab(startTab);
  }

  // The exam admin's extra pages (Progress, Exams) live in their own file, loaded the first time they are asked for.
  function tabsHtml(active) {
    if (!S || !S.data || !S.data.can_setup) return '';
    const t = [['sheets', 'My sheets'], ['progress', 'Progress'], ['exams', 'Exams']];
    return `<div class="mk-chips">${t.map(([k, n]) => `<button class="mk-chip ${active === k ? 'on' : ''}" data-a="tab" data-v="${k}">${n}</button>`).join('')}</div>`;
  }
  function adminScript() {
    if (window.CCPC_EXAMADMIN) return Promise.resolve();
    const me = document.querySelector('script[src*="/js/marks-entry.js"]');
    const v = me ? (me.getAttribute('src').split('?v=')[1] || '') : '';
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = '/js/exam-admin.js' + (v ? '?v=' + v : '');
      sc.onload = resolve;
      sc.onerror = () => { sc.remove(); reject(new Error('Could not load this page. Check your connection and try again.')); };
      document.head.appendChild(sc);
    });
  }
  async function gotoTab(v) {
    S.returnTab = null;
    if (v === 'sheets') return loadHome();
    S.mode = 'admin'; S.sheet = null; S.lastTab = v;
    S.host.innerHTML = '<div class="mk-root"><p class="mk-empty">Loading…</p></div>'; applyLook();
    try {
      await adminScript();
      await window.CCPC_EXAMADMIN.open(S.host, {
        api: S.B.api, toast: S.B.toast, tabs: tabsHtml, applyLook, legacy: S.B.legacy,
        goto: gotoTab,
        openSheet: args => { S.returnTab = S.lastTab; return openSheet(args); },
      }, v);
    } catch (e) {
      S.host.innerHTML = `<div class="mk-root"><p class="mk-note">${esc(e.message || 'Could not load.')}</p><button class="mk-btn" data-a="reload">Try again</button></div>`; applyLook();
    }
  }

  async function loadHome() {
    try {
      const res = await S.B.api('get_my_marks_sheets', {});
      if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not load your sheets.');
      S.data = res;
      S.sheet = null;
      renderHome();
    } catch (e) {
      S.host.innerHTML = `<div class="mk-root"><p class="mk-note">${esc(e.message || 'Could not load.')}</p><button class="mk-btn" data-a="reload">Try again</button></div>`;
      applyLook();
    }
  }

  // ── home: what is waiting to be filled in ─────────────────────────────
  function rowStats(sub, sec) {
    let got = 0, want = 0;
    sub.parts.forEach(p => { got += sec.entered[p.id] || 0; want += sec.total; });
    return { got, want, pct: want ? Math.round(got * 100 / want) : 0, done: want > 0 && got >= want };
  }
  // The sheets the filters on the home page leave showing.
  function homeRows() {
    const q = S.filter.trim().toLowerCase(), out = [];
    S.data.exams.forEach(ex => {
      if (S.examChip && ex.exam_name + '|' + ex.term !== S.examChip) return;
      if (S.classChip && ex.class_label !== S.classChip) return;
      ex.subjects.forEach(sub => sub.sections.forEach(sec => {
        const hay = `${ex.class_label} ${ex.exam_name} ${sub.name} ${sec.class} ${sec.section}`.toLowerCase();
        if (q && !hay.includes(q)) return;
        out.push({ ex, sub, sec, st: rowStats(sub, sec) });
      }));
    });
    return out;
  }
  function renderHome() {
    S.mode = 'home';
    const d = S.data;
    const q = S.filter.trim().toLowerCase();
    const classes = [...new Set(d.exams.map(ex => ex.class_label))];
    const total = d.exams.reduce((n, ex) => n + ex.subjects.reduce((m, sub) => m + sub.sections.length, 0), 0);
    // a school-wide list is long: start on the first class instead of showing a thousand cards
    if (S.classChip === undefined || S.classChip === null) S.classChip = total > 60 && classes.length > 1 ? classes[0] : '';
    let sheets = 0, done = 0, mid = 0;
    d.exams.forEach(ex => ex.subjects.forEach(sub => sub.sections.forEach(sec => { sheets++; const st = rowStats(sub, sec); if (st.done) done++; else if (st.got) mid++; })));
    const chips = d.exams.length > 1 ? [...new Map(d.exams.map(ex => [String(ex.exam_name + '|' + ex.term), ex.exam_name])).entries()] : [];
    const blocks = d.exams.filter(ex => (!S.examChip || ex.exam_name + '|' + ex.term === S.examChip) && (!S.classChip || ex.class_label === S.classChip)).map(ex => {
      const rows = [];
      ex.subjects.forEach(sub => sub.sections.forEach(sec => {
        const hay = `${ex.class_label} ${ex.exam_name} ${sub.name} ${sec.class} ${sec.section}`.toLowerCase();
        if (q && !hay.includes(q)) return;
        rows.push({ sub, sec, st: rowStats(sub, sec) });
      }));
      rows.sort((a, b) => (a.st.done - b.st.done) || (a.st.got ? 0 : 1) - (b.st.got ? 0 : 1) || String(a.sub.name).localeCompare(b.sub.name) || String(a.sec.section).localeCompare(String(b.sec.section), undefined, { numeric: true }));
      if (!rows.length) return '';
      return `<div class="mk-ex"><h3>${esc(ex.class_label)} <span>· ${esc(ex.exam_name)}${ex.year ? ' · ' + esc(ex.year) : ''}${ex.locked ? ' · locked' : ''}</span></h3>
        <div class="mk-grid">${rows.map(r => `<button class="mk-row ${r.st.done ? 'done' : ''}" data-a="open" data-ex="${ex.exam_id}" data-sub="${r.sub.subject_id}" data-cls="${esc(r.sec.class)}" data-sec="${esc(r.sec.section)}">
          <div class="a"><b>${esc(r.sub.name)}</b><span>${esc(r.sec.class)}${r.sec.section ? ' - ' + esc(r.sec.section) : ''}</span></div>
          <div class="p">${r.sub.parts.map(p => `${esc(p.name)} ${r.sec.entered[p.id] || 0}/${r.sec.total}`).join(' · ')}</div>
          <div class="mk-bar"><i style="width:${r.st.pct}%"></i></div>
          <div class="g"><span>${r.st.pct}%</span><em>${ex.locked ? 'Locked' : r.st.done ? 'Done ✓ · review' : r.st.got ? 'Continue ›' : 'Enter marks ›'}</em></div>
        </button>`).join('')}</div></div>`;
    }).join('');
    const hint = d.is_admin ? 'No exam has a part open for entry. Open the Exams tab above and create one.' : 'Nothing is assigned to you right now. Ask the exam admin to add you under Marks Entry Teachers.';
    S.host.innerHTML = `<div class="mk-root">
      ${tabsHtml('sheets')}
      <div class="mk-h"><div><h2>Marks Entry</h2><div class="mk-sub">Your subjects · type the marks, they save as you go</div></div><span class="mk-sp"></span>
        <input class="mk-find" data-a="find" placeholder="Find a class, subject…" value="${esc(S.filter)}">
        <button class="mk-btn" data-a="dlall" title="One Excel file with a worksheet for each of your sheets">⬇ Excel (all)</button>
        <button class="mk-btn" data-a="upload" title="Upload a filled Excel or CSV file">⬆ Upload</button>
        <button class="mk-btn" data-a="look">🎨 Look</button></div>
      ${chips.length ? `<div class="mk-chips"><button class="mk-chip ${S.examChip ? '' : 'on'}" data-a="chip" data-v="">All exams</button>${chips.map(([k, n]) => `<button class="mk-chip ${S.examChip === k ? 'on' : ''}" data-a="chip" data-v="${esc(k)}">${esc(n)}</button>`).join('')}</div>` : ''}
      ${classes.length > 1 ? `<div class="mk-chips"><button class="mk-chip ${S.classChip ? '' : 'on'}" data-a="cchip" data-v="">All classes</button>${classes.map(c => `<button class="mk-chip ${S.classChip === c ? 'on' : ''}" data-a="cchip" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      ${sheets ? `<div class="mk-sum"><span class="mk-pill ok">${done} done</span><span class="mk-pill mid">${mid} in progress</span><span class="mk-pill">${sheets - done - mid} not started</span></div>` : ''}
      ${blocks || `<p class="mk-empty">${sheets ? 'Nothing matches that search.' : hint}</p>`}
    </div>`;
    applyLook();
    const f = S.host.querySelector('.mk-find');
    if (f && S.filter) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  }

  // ── a sheet ───────────────────────────────────────────────────────────
  function draftKey(sh) { return `ccpcMarks:${S.B.userId || ''}:${sh.exam_id}:${sh.subject_id}:${sh.class}:${sh.section}`; }
  function baseVal(stu, pid) { const v = stu.marks[pid]; return v === null || v === undefined ? '' : String(v); }
  function curVal(stu, pid) { const k = kk(stu.student_id, pid); return S.edits.has(k) ? S.edits.get(k) : baseVal(stu, pid); }
  function checkVal(part, raw) {
    if (raw === '') return '';
    const n = Number(raw);
    if (!isFinite(n) || !/^\d*\.?\d*$/.test(raw)) return 'Numbers only';
    if (n < 0) return 'Below 0';
    if (n > part.full) return `Out of ${part.full} only`;
    return '';
  }
  async function openSheet(args) {
    if (S.timer) { clearTimeout(S.timer); S.timer = null; }
    S.host.innerHTML = '<div class="mk-root"><p class="mk-empty">Opening the sheet…</p></div>'; applyLook();
    try {
      const res = await S.B.api('get_marks_sheet', { exam_id: args.exam_id, subject_id: args.subject_id, class: args.class, section: args.section });
      if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not open this sheet.');
      S.sheet = res.sheet;
    } catch (e) { S.B.toast(e.message || 'Could not open this sheet.', 'error'); return renderHome(); }
    S.edits = new Map(); S.refused = new Map(); S.mPart = 0; S.mIdx = 0; S.mList = false; S.restored = 0;
    const sh = S.sheet;
    sh.parts = sh.parts.filter(p => p.open);
    try {
      const d = JSON.parse(localStorage.getItem(draftKey(sh)) || 'null');
      if (d && typeof d === 'object') {
        const ids = new Set(sh.roster.map(s => String(s.student_id)));
        Object.keys(d).forEach(k => {
          const [sid, pid] = k.split('|');
          const stu = sh.roster.find(s => String(s.student_id) === sid);
          const part = sh.parts.find(p => String(p.id) === pid);
          if (!stu || !part || !ids.has(sid)) return;
          if (String(d[k]) !== baseVal(stu, part.id)) { S.edits.set(kk(stu.student_id, part.id), String(d[k])); S.restored++; }
        });
      }
    } catch (e) { /* no draft */ }
    renderSheet();
    if (S.restored) setState(`Restored ${S.restored} unsaved mark${S.restored === 1 ? '' : 's'} from this device. Press Save.`, 'bad');
  }
  function storeDraft() {
    const sh = S.sheet; if (!sh) return;
    try {
      if (!S.edits.size) localStorage.removeItem(draftKey(sh));
      else localStorage.setItem(draftKey(sh), JSON.stringify(Object.fromEntries(S.edits)));
    } catch (e) { /* storage full or blocked */ }
  }
  function setState(text, cls) {
    const el = S.host.querySelector('.mk-state');
    if (el) { el.textContent = text; el.className = 'mk-state' + (cls ? ' ' + cls : ''); }
  }
  function dirtyCount() { return S.edits.size; }
  function invalidCount() {
    let n = 0;
    S.sheet.roster.forEach(stu => S.sheet.parts.forEach(p => { if (checkVal(p, curVal(stu, p.id))) n++; }));
    return n;
  }
  function updateState() {
    const d = dirtyCount(), bad = invalidCount();
    if (S.saving) return setState('Saving…');
    if (bad) return setState(`${bad} mark${bad === 1 ? ' needs' : 's need'} fixing before ${bad === 1 ? 'it' : 'they'} can be saved`, 'bad');
    if (d) return setState(`${d} change${d === 1 ? '' : 's'} not saved yet`);
    setState(S.savedAt ? 'All saved ' + S.savedAt : 'Nothing changed yet', S.savedAt ? 'ok' : '');
  }
  function schedule() {
    storeDraft(); updateState();
    if (S.timer) clearTimeout(S.timer);
    S.timer = setTimeout(() => { S.timer = null; save(true); }, 6000);
  }

  // an edit to one cell
  function setCell(stu, part, raw) {
    const v = ascii(raw);
    const k = kk(stu.student_id, part.id);
    if (v === baseVal(stu, part.id)) S.edits.delete(k); else S.edits.set(k, v);
    S.refused.delete(k);
    schedule();
    return v;
  }

  async function save(quiet) {
    const sh = S.sheet; if (!sh || S.saving) return true;
    if (S.timer) { clearTimeout(S.timer); S.timer = null; }
    const entries = [], snap = new Map();
    S.edits.forEach((v, k) => {
      const [sid, pid] = k.split('|');
      const part = sh.parts.find(p => String(p.id) === pid);
      if (!part || checkVal(part, v)) return;
      entries.push({ student_id: sid, component_type_id: part.id, marks: v });
      snap.set(k, v);
    });
    if (!entries.length) { updateState(); if (!quiet && invalidCount()) S.B.toast('Fix the red marks first.', 'error'); return !invalidCount(); }
    S.saving = true; updateState();
    try {
      const res = await S.B.api('save_marks_sheet', { exam_id: sh.exam_id, subject_id: sh.subject_id, class: sh.class, section: sh.section, entries });
      if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not save.');
      const refused = new Map((res.refused || []).map(r => [kk(r.student_id, r.component_type_id), r.reason]));
      snap.forEach((v, k) => {
        if (refused.has(k)) { S.refused.set(k, refused.get(k)); return; }
        const [sid, pid] = k.split('|');
        const stu = sh.roster.find(s => String(s.student_id) === sid);
        if (stu) stu.marks[pid] = v === '' ? null : Number(v);
        if (S.edits.get(k) === v) S.edits.delete(k);
      });
      const t = new Date();
      S.savedAt = 'at ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
      S.saving = false;
      storeDraft();
      if (refused.size) { setState(`Saved ${res.saved}. ${refused.size} refused: ${[...refused.values()][0]}`, 'bad'); paintAll(); }
      else { updateState(); if (!quiet) S.B.toast(`Saved ${res.saved} mark${res.saved === 1 ? '' : 's'}.`, 'success'); }
      if (S.edits.size && !refused.size) schedule();
      return !refused.size;
    } catch (e) {
      S.saving = false;
      setState((e.message || 'Could not save') + ' — your marks are kept on this device.', 'bad');
      if (!quiet) S.B.toast(e.message || 'Could not save.', 'error');
      return false;
    }
  }

  function renderSheet() {
    S.mode = isMobile() ? 'phone' : 'desk';
    if (S.mode === 'phone') renderPhone(); else renderDesk();
    applyLook();
    updateState();
  }

  // ── desktop grid ──────────────────────────────────────────────────────
  function cellClass(part, raw, k) {
    const bad = checkVal(part, raw);
    if (S.refused.has(k)) return 'mk-in refused';
    if (bad) return 'mk-in bad';
    const n = num(raw);
    return 'mk-in' + (n != null && part.pass && n < part.pass ? ' low' : '') + (S.edits.has(k) ? ' dirty' : '');
  }
  function rowTotal(stu) {
    let t = null;
    S.sheet.parts.forEach(p => { const n = num(curVal(stu, p.id)); if (n != null && !checkVal(p, curVal(stu, p.id))) t = (t || 0) + n; });
    return t;
  }
  function renderDesk() {
    const sh = S.sheet;
    const head = sh.parts.map(p => `<th>${esc(p.name)}<small>out of ${fmt(p.full)}${p.pass ? ' · pass ' + fmt(p.pass) : ''}</small></th>`).join('');
    const rows = sh.roster.map((stu, ri) => `<tr data-sid="${esc(stu.student_id)}"><td class="rl">${esc(stu.roll)}</td>
      <td class="l"><div class="nm">${S.B.avatar(stu.student_name, stu.photo, 'w-7 h-7')}<span>${esc(stu.student_name)}</span></div></td>
      ${sh.parts.map((p, ci) => { const raw = curVal(stu, p.id), k = kk(stu.student_id, p.id); return `<td><input class="${cellClass(p, raw, k)}" ${numAttrs()} autocomplete="off" data-r="${ri}" data-c="${ci}" data-sid="${esc(stu.student_id)}" data-pid="${p.id}" value="${esc(raw)}" ${sh.locked ? 'disabled' : ''} title="${esc(S.refused.get(k) || checkVal(p, raw) || '')}"></td>`; }).join('')}
      <td class="mk-tot" data-tot="${esc(stu.student_id)}">${fmt(rowTotal(stu))}</td></tr>`).join('');
    S.host.innerHTML = `<div class="mk-root">
      <div class="mk-top"><button class="mk-btn" data-a="back">‹ Back</button>
        <div><h2>${esc(sh.subject_name)} · ${esc(sh.class)}${sh.section ? '-' + esc(sh.section) : ''}</h2><div class="mk-sub">${esc(sh.class_label)} · ${esc(sh.exam_name)}</div></div>
        <span class="mk-sp"></span><span class="mk-state"></span>
        <button class="mk-btn" data-a="dlx" title="Excel file with this sheet">⬇ Excel</button>
        <button class="mk-btn" data-a="dlcsv" title="CSV file with this sheet">⬇ CSV</button>
        ${sh.locked ? '' : '<button class="mk-btn" data-a="upload" title="Upload a filled Excel or CSV file">⬆ Upload</button>'}
        <button class="mk-btn" data-a="look">🎨 Look</button>
        ${sh.locked ? '<span class="mk-pill mid">Exam locked</span>' : '<button class="mk-btn pri" data-a="save">Save</button>'}</div>
      <div class="mk-tw"><table class="mk-t"><thead><tr><th>Roll</th><th class="l">Name</th>${head}<th>Total</th></tr></thead><tbody>${rows || '<tr><td colspan="9" class="mk-empty">No students in this section.</td></tr>'}</tbody></table></div>
      <div class="mk-foot" id="mkStats"></div>
    </div>`;
    paintStats();
  }
  function paintStats() {
    const el = S.host.querySelector('#mkStats'); if (!el) return;
    const sh = S.sheet;
    el.innerHTML = sh.parts.map(p => {
      const vals = sh.roster.map(stu => curVal(stu, p.id)).filter(v => v !== '' && !checkVal(p, v)).map(Number);
      if (!vals.length) return `<div class="mk-st"><b>${esc(p.name)}</b> · none entered (0/${sh.roster.length})</div>`;
      const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
      const low = p.pass ? vals.filter(v => v < p.pass).length : 0;
      return `<div class="mk-st"><b>${esc(p.name)}</b> · ${vals.length}/${sh.roster.length} entered · avg <b>${fmt(avg)}</b> · high <b>${fmt(Math.max(...vals))}</b> · low <b>${fmt(Math.min(...vals))}</b>${p.pass ? ` · below pass <b>${low}</b>` : ''}</div>`;
    }).join('');
  }
  function paintAll() {
    if (S.mode === 'desk') {
      S.host.querySelectorAll('input.mk-in').forEach(inp => {
        const stu = S.sheet.roster[Number(inp.dataset.r)], part = S.sheet.parts[Number(inp.dataset.c)];
        const k = kk(stu.student_id, part.id);
        inp.className = cellClass(part, inp.value, k);
        inp.title = S.refused.get(k) || checkVal(part, inp.value) || '';
      });
      paintStats();
    }
  }
  function onDeskInput(inp) {
    const stu = S.sheet.roster[Number(inp.dataset.r)], part = S.sheet.parts[Number(inp.dataset.c)];
    const v = setCell(stu, part, inp.value);
    if (v !== inp.value) inp.value = v;
    const k = kk(stu.student_id, part.id);
    inp.className = cellClass(part, v, k);
    inp.title = checkVal(part, v) || '';
    const t = S.host.querySelector(`[data-tot="${CSS_ESC(stu.student_id)}"]`);
    if (t) t.textContent = fmt(rowTotal(stu));
    paintStats();
  }
  const CSS_ESC = s => (window.CSS && window.CSS.escape ? window.CSS.escape(String(s)) : String(s).replace(/"/g, '\\"'));
  function cellAt(r, c) { return S.host.querySelector(`input.mk-in[data-r="${r}"][data-c="${c}"]`); }
  function focusCell(el) { if (el) { el.focus(); el.select(); } }
  function onDeskKey(e, inp) {
    const r = Number(inp.dataset.r), c = Number(inp.dataset.c);
    const rows = S.sheet.roster.length, cols = S.sheet.parts.length;
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (r + 1 < rows) focusCell(cellAt(r + 1, c)); else if (e.key === 'Enter' && c + 1 < cols) focusCell(cellAt(0, c + 1));
    } else if (e.key === 'ArrowUp') { e.preventDefault(); if (r > 0) focusCell(cellAt(r - 1, c)); }
    else if (e.key === 'ArrowRight' && (inp.selectionStart === inp.value.length)) { if (c + 1 < cols) { e.preventDefault(); focusCell(cellAt(r, c + 1)); } }
    else if (e.key === 'ArrowLeft' && (inp.selectionEnd === 0)) { if (c > 0) { e.preventDefault(); focusCell(cellAt(r, c - 1)); } }
  }
  // Pasting a block copied from Excel fills rows downwards and parts to the right.
  function onDeskPaste(e, inp) {
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (!/[\n\t]/.test(text.replace(/\r?\n$/, ''))) return;
    e.preventDefault();
    const lines = text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
    const r0 = Number(inp.dataset.r), c0 = Number(inp.dataset.c);
    lines.forEach((line, i) => line.split('\t').forEach((cell, j) => {
      const el = cellAt(r0 + i, c0 + j); if (!el) return;
      const stu = S.sheet.roster[r0 + i], part = S.sheet.parts[c0 + j];
      el.value = setCell(stu, part, cell);
      el.className = cellClass(part, el.value, kk(stu.student_id, part.id));
      const t = S.host.querySelector(`[data-tot="${CSS_ESC(stu.student_id)}"]`); if (t) t.textContent = fmt(rowTotal(stu));
    }));
    paintStats();
  }

  // ── phone: one part at a time, next student of the same part ─────────
  function partDone(p) { return S.sheet.roster.filter(s => curVal(s, p.id) !== '').length; }
  function renderPhone() {
    const sh = S.sheet;
    if (!sh.parts.length) { S.host.innerHTML = '<div class="mk-root"><p class="mk-empty">No part is open on this sheet.</p></div>'; return; }
    if (S.mPart >= sh.parts.length) S.mPart = 0;
    const p = sh.parts[S.mPart];
    const n = sh.roster.length;
    if (S.mIdx >= n) S.mIdx = Math.max(0, n - 1);
    S.host.innerHTML = `<div class="mk-root"><div class="mk-m">
      <div class="mk-m-top"><button class="mk-btn" data-a="back" style="min-height:44px">‹</button>
        <h2>${esc(sh.subject_name)}<br><span class="mk-sub">${esc(sh.class)}${sh.section ? '-' + esc(sh.section) : ''} · ${esc(sh.exam_name)}</span></h2>
        <button class="mk-btn" data-a="look" style="min-height:44px">🎨</button></div>
      <div class="mk-tabs">${sh.parts.map((q, i) => `<button class="mk-tab ${i === S.mPart ? 'on' : ''}" data-a="mpart" data-i="${i}">${esc(q.name)}<small>${partDone(q)}/${n}</small></button>`).join('')}</div>
      <div class="mk-prog"><i id="mkProg" style="width:0"></i></div>
      <div id="mkCard"></div>
      <div class="mk-m-actions"><button class="mk-btn" data-a="mlist">${S.mList ? 'Hide list' : 'Show list'}</button><button class="mk-btn" data-a="mblank">Go to first blank</button>${sh.locked ? '' : '<button class="mk-btn pri" data-a="save">Save</button>'}</div>
      <div class="mk-m-actions"><button class="mk-btn" data-a="dlx">⬇ Excel</button>${sh.locked ? '' : '<button class="mk-btn" data-a="upload">⬆ Upload</button>'}</div>
      <div class="mk-state" style="margin-top:8px;text-align:center"></div>
      <div id="mkList"></div>
    </div></div>`;
    paintCard(false);
  }
  function paintCard(keepFocus) {
    const sh = S.sheet, p = sh.parts[S.mPart], n = sh.roster.length;
    const stu = sh.roster[S.mIdx];
    const card = S.host.querySelector('#mkCard');
    if (!card) return;
    if (!stu) { card.innerHTML = '<p class="mk-empty">No students in this section.</p>'; return; }
    const raw = curVal(stu, p.id), bad = S.refused.get(kk(stu.student_id, p.id)) || checkVal(p, raw);
    const last = S.mIdx >= n - 1;
    const existing = card.querySelector('.mk-big');
    if (!existing) {
      card.innerHTML = `<div class="mk-card"><div class="cnt"></div><div class="av"></div><div class="rl"></div><div class="nm"></div>
        <input class="mk-big" type="number" inputmode="decimal" step="any" min="0" enterkeyhint="next" autocomplete="off" ${sh.locked ? 'disabled' : ''}>
        <div class="mk-hint"></div></div>
        <div class="mk-nav"><button class="mk-btn" data-a="mprev">‹ Previous</button><button class="mk-btn pri nx" data-a="mnext"></button></div>`;
    }
    card.querySelector('.cnt').textContent = `${p.name} · student ${S.mIdx + 1} of ${n}`;
    card.querySelector('.av').innerHTML = S.B.avatar(stu.student_name, stu.photo, 'w-14 h-14');
    card.querySelector('.rl').textContent = 'Roll ' + stu.roll;
    card.querySelector('.nm').textContent = stu.student_name;
    const inp = card.querySelector('.mk-big');
    inp.value = raw; inp.className = 'mk-big' + (bad ? ' bad' : '');
    const hint = card.querySelector('.mk-hint');
    hint.className = 'mk-hint' + (bad ? ' bad' : '');
    hint.textContent = bad || `out of ${fmt(p.full)}${p.pass ? ' · pass ' + fmt(p.pass) : ''}`;
    card.querySelector('[data-a="mprev"]').disabled = S.mIdx === 0;
    card.querySelector('[data-a="mnext"]').textContent = last ? (S.mPart + 1 < sh.parts.length ? 'Finish ' + p.name + ' ✓' : 'Finish ✓') : 'Next ›';
    S.host.querySelector('#mkProg').style.width = Math.round(partDone(p) * 100 / Math.max(1, n)) + '%';
    const tabs = S.host.querySelectorAll('.mk-tab small');
    sh.parts.forEach((q, i) => { if (tabs[i]) tabs[i].textContent = partDone(q) + '/' + n; });
    paintList();
    if (keepFocus && !sh.locked) { inp.focus(); inp.select(); }
  }
  function paintList() {
    const box = S.host.querySelector('#mkList'); if (!box) return;
    if (!S.mList) { box.innerHTML = ''; return; }
    const p = S.sheet.parts[S.mPart];
    box.innerHTML = `<div class="mk-lst">${S.sheet.roster.map((s, i) => { const v = curVal(s, p.id); return `<button class="mk-li ${i === S.mIdx ? 'cur' : ''}" data-a="mjump" data-i="${i}"><b>${esc(s.roll)}</b><span>${esc(s.student_name)}</span><i class="${v === '' ? 'empty' : ''}">${v === '' ? '—' : esc(v)}</i></button>`; }).join('')}</div>`;
  }
  async function phoneNext() {
    const sh = S.sheet, n = sh.roster.length;
    if (S.mIdx < n - 1) { S.mIdx++; paintCard(true); return; }
    // end of this part: save, then offer the next part
    const ok = await save(true);
    if (ok) S.B.toast(sh.parts[S.mPart].name + ' finished and saved.', 'success');
    if (S.mPart + 1 < sh.parts.length) { S.mPart++; S.mIdx = 0; renderPhone(); const i = S.host.querySelector('.mk-big'); if (i) { i.focus(); i.select(); } }
  }

  // ── Look box ──────────────────────────────────────────────────────────
  function openLook() {
    const d = S.data || { settings: {}, is_admin: false };
    const cur = effectiveLook();
    const school = d.settings || {};
    let pick = cur.theme;
    let custom = Object.assign({ head: '#1e293b', stripe: '#f1f5f9', input: '#ffffff', focus: '#2563eb', text: '#0f172a' }, cur.custom || school.custom || {});
    let ctOn = !!school.class_teacher_enter;
    const ov = document.createElement('div');
    ov.className = 'mk-ov';
    const draw = () => {
      ov.innerHTML = `<div class="mk-box"><h3>Look of the number sheet</h3><p>Pick colours that are easy to read. “On this device” changes only your screen; “For everyone” changes it for all teachers.</p>
        <div class="mk-sw">${Object.keys(THEMES).map(id => { const v = themeVars(id, custom); return `<button class="mk-swb ${pick === id ? 'on' : ''}" data-t="${id}"><div class="pv"><div style="background:${v.head}"></div><div style="background:${v.row}"></div><div style="background:${v.stripe}"></div><div class="in" style="background:${v.row}"><span style="background:${v.input};color:${v.inputT};border:2px solid ${v.focus};border-radius:6px;padding:0 14px">18</span></div></div><b>${THEMES[id].label}</b><small>${THEMES[id].note}</small></button>`; }).join('')}</div>
        ${pick === 'custom' ? `<div class="mk-cust">${KEYS.map(([k, label]) => `<label>${label}<input type="color" data-c="${k}" value="${custom[k]}"></label>`).join('')}</div>` : ''}
        ${d.is_admin ? `<label class="mk-tg"><input type="checkbox" data-ct ${ctOn ? 'checked' : ''}><span>Class teachers can enter the marks of every subject of their own class<small>Off: only the subject teacher (set in Marks Entry Teachers) can enter. Applies to everyone when you press “For everyone”.</small></span></label>` : ''}
        <div class="mk-bt"><button class="mk-btn" data-x="close">Cancel</button>${personalLook() ? '<button class="mk-btn" data-x="reset">Use the school look</button>' : ''}<button class="mk-btn ${d.is_admin ? '' : 'pri'}" data-x="mine">On this device</button>${d.is_admin ? '<button class="mk-btn pri" data-x="all">For everyone</button>' : ''}</div></div>`;
    };
    draw();
    document.body.appendChild(ov);
    const preview = () => { const root = S.host.querySelector('.mk-root'); if (root) root.setAttribute('style', themeStyle(pick, custom)); };
    ov.addEventListener('click', async e => {
      const t = e.target.closest('[data-t]');
      if (t) { pick = t.dataset.t; draw(); preview(); return; }
      if (e.target === ov) { ov.remove(); applyLook(); return; }
      const x = e.target.closest('[data-x]'); if (!x) return;
      if (x.dataset.x === 'close') { ov.remove(); applyLook(); }
      else if (x.dataset.x === 'reset') { try { localStorage.removeItem(PERSONAL); } catch (er) {} ov.remove(); applyLook(); }
      else if (x.dataset.x === 'mine') { try { localStorage.setItem(PERSONAL, JSON.stringify({ theme: pick, custom })); } catch (er) {} ov.remove(); applyLook(); S.B.toast('Look saved on this device.', 'success'); }
      else if (x.dataset.x === 'all') {
        try {
          const res = await S.B.api('save_marks_entry_settings', { theme: pick, custom, class_teacher_enter: ctOn });
          if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not save.');
          S.data.settings = res.settings; try { localStorage.removeItem(PERSONAL); } catch (er) {}
          ov.remove(); applyLook(); S.B.toast('Saved for everyone.', 'success');
        } catch (er) { S.B.toast(er.message || 'Could not save.', 'error'); }
      }
    });
    ov.addEventListener('input', e => {
      if (e.target.dataset.c) { custom[e.target.dataset.c] = e.target.value; preview(); const sw = ov.querySelector('[data-t="custom"] .pv'); if (sw) { /* redrawn on next pick */ } }
    });
    ov.addEventListener('change', e => { if (e.target.hasAttribute('data-ct')) ctOn = e.target.checked; });
  }

  // ── one set of listeners for the whole page ───────────────────────────
  function bindOnce(host) {
    if (host._mk) return; host._mk = true;
    host.addEventListener('click', async e => {
      const b = e.target.closest('[data-a]'); if (!b || !S) return;
      const a = b.dataset.a;
      if (a === 'open') return openSheet({ exam_id: b.dataset.ex, subject_id: b.dataset.sub, class: b.dataset.cls, section: b.dataset.sec });
      if (a === 'tab') return gotoTab(b.dataset.v);
      if (a === 'chip') { S.examChip = b.dataset.v; return renderHome(); }
      if (a === 'cchip') { S.classChip = b.dataset.v; return renderHome(); }
      if (a === 'look') return openLook();
      if (a === 'reload') return loadHome();
      if (a === 'back') { if (S.sheet && (dirtyCount() || S.saving)) { const ok = await save(true); if (!ok && invalidCount()) { S.B.toast('Some marks are still red — fix them, or they stay saved on this device.', 'error'); } } if (S.timer) { clearTimeout(S.timer); S.timer = null; } if (S.returnTab) { const t = S.returnTab; S.returnTab = null; return gotoTab(t); } return loadHome(); }
      if (a === 'save') return save(false);
      if (a === 'dlx') return downloadSheetXlsx();
      if (a === 'dlcsv') return downloadSheetCsv();
      if (a === 'dlall') return downloadAllXlsx();
      if (a === 'upload') return pickUpload();
      if (a === 'mpart') { S.mPart = Number(b.dataset.i); S.mIdx = 0; return renderPhone(); }
      if (a === 'mprev') { if (S.mIdx > 0) { S.mIdx--; paintCard(true); } return; }
      if (a === 'mnext') return phoneNext();
      if (a === 'mlist') { S.mList = !S.mList; b.textContent = S.mList ? 'Hide list' : 'Show list'; return paintList(); }
      if (a === 'mjump') { S.mIdx = Number(b.dataset.i); S.mList = false; b.closest('.mk-m').querySelector('[data-a="mlist"]').textContent = 'Show list'; paintList(); return paintCard(true); }
      if (a === 'mblank') {
        const p = S.sheet.parts[S.mPart];
        const i = S.sheet.roster.findIndex(s => curVal(s, p.id) === '');
        if (i < 0) return S.B.toast('Every student has a mark for ' + p.name + '.', 'success');
        S.mIdx = i; return paintCard(true);
      }
    });
    host.addEventListener('input', e => {
      if (!S) return;
      if (e.target.dataset.a === 'find') { S.filter = e.target.value; return renderHome(); }
      if (!S.sheet) return;
      if (e.target.classList.contains('mk-in')) return onDeskInput(e.target);
      if (e.target.classList.contains('mk-big')) {
        const stu = S.sheet.roster[S.mIdx], p = S.sheet.parts[S.mPart];
        const v = setCell(stu, p, e.target.value);
        if (v !== e.target.value) e.target.value = v;
        const bad = checkVal(p, v);
        e.target.className = 'mk-big' + (bad ? ' bad' : '');
        const h = S.host.querySelector('.mk-hint');
        if (h) { h.className = 'mk-hint' + (bad ? ' bad' : ''); h.textContent = bad || `out of ${fmt(p.full)}${p.pass ? ' · pass ' + fmt(p.pass) : ''}`; }
        const pr = S.host.querySelector('#mkProg'); if (pr) pr.style.width = Math.round(partDone(p) * 100 / Math.max(1, S.sheet.roster.length)) + '%';
      }
    });
    host.addEventListener('keydown', e => {
      if (!S || !S.sheet) return;
      if (e.target.classList.contains('mk-in')) return onDeskKey(e, e.target);
      if (e.target.classList.contains('mk-big') && e.key === 'Enter') { e.preventDefault(); phoneNext(); }
    });
    host.addEventListener('paste', e => { if (S && S.sheet && e.target.classList.contains('mk-in')) onDeskPaste(e, e.target); });
    host.addEventListener('focusin', e => { if (e.target.classList && (e.target.classList.contains('mk-in') || e.target.classList.contains('mk-big'))) setTimeout(() => { try { e.target.select(); } catch (er) {} }, 0); });
    if (winBound) return; winBound = true;
    window.addEventListener('resize', () => {
      if (!S || !document.body.contains(S.host) || !S.sheet) return;
      const want = isMobile() ? 'phone' : 'desk';
      if (want !== S.mode) renderSheet();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && S && S.sheet && document.body.contains(S.host)) save(true); });
  }
  let winBound = false;

  // ── Excel / CSV: download a sheet, fill it in anywhere, upload it back ─
  // The workbook carries a hidden "_key" worksheet naming the exam, subject and
  // section of every worksheet, so an upload finds its own sheet and a wrong file
  // is refused. Students are matched by the ID column (Roll is the fallback).
  const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx-js-style@1.2.0/dist/xlsx.bundle.js';
  function ensureXlsx() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = XLSX_URL; sc.onload = resolve;
      sc.onerror = () => { sc.remove(); reject(new Error('Could not load the Excel tool. Check your connection and try again.')); };
      document.head.appendChild(sc);
    });
  }
  const safeFile = t => String(t || 'marks').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'marks';
  const sheetTag = sh => `${sh.class}${sh.section ? '-' + sh.section : ''}`;
  function valueOf(sh, stu, pid, useEdits) { const raw = useEdits ? curVal(stu, pid) : baseVal(stu, pid); return raw; }

  function buildWorksheet(X, sh, useEdits) {
    const parts = sh.parts, HR = 5;
    const cols = 3 + parts.length + 1;
    const aoa = [
      [`${sh.exam_name} — ${sh.class_label}`],
      [`Subject: ${sh.subject_name}   ·   Class ${sheetTag(sh)}`],
      [`Out of:  ${parts.map(p => `${p.name} ${fmt(p.full)}${p.pass ? ' (pass ' + fmt(p.pass) + ')' : ''}`).join('   ·   ')}`],
      ['Type the marks in the yellow boxes only. Leave a box empty when there is no mark yet. Do not change the ID column.'],
      ['ID', 'Roll', 'Name', ...parts.map(p => `${p.name} (${fmt(p.full)})`), 'Total'],
    ];
    sh.roster.forEach(stu => aoa.push([String(stu.student_id), isFinite(Number(stu.roll)) && stu.roll !== '' ? Number(stu.roll) : stu.roll, stu.student_name, ...parts.map(p => { const n = num(valueOf(sh, stu, p.id, useEdits)); return n == null ? '' : n; }), '']));
    const ws = X.utils.aoa_to_sheet(aoa);
    const thin = { style: 'thin', color: { rgb: '94A3B8' } }, box = { top: thin, bottom: thin, left: thin, right: thin };
    const cell = (r, c) => { const ref = X.utils.encode_cell({ r, c }); if (!ws[ref]) ws[ref] = { t: 's', v: '' }; return ws[ref]; };
    ws['!merges'] = [0, 1, 2, 3].map(r => ({ s: { r, c: 0 }, e: { r, c: cols - 1 } }));
    cell(0, 0).s = { font: { bold: true, sz: 15 }, alignment: { horizontal: 'center', vertical: 'center' } };
    cell(1, 0).s = { font: { bold: true, sz: 12 }, alignment: { horizontal: 'center' } };
    cell(2, 0).s = { font: { sz: 11 }, alignment: { horizontal: 'center' } };
    cell(3, 0).s = { font: { italic: true, sz: 10, color: { rgb: '92400E' } }, fill: { fgColor: { rgb: 'FEF3C7' } }, alignment: { horizontal: 'center', wrapText: true } };
    for (let c = 0; c < cols; c++) cell(HR - 1, c).s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E293B' } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: box };
    const first = HR, last = HR + sh.roster.length - 1;
    for (let r = first; r <= last; r++) {
      const stripe = (r - first) % 2 ? { fgColor: { rgb: 'F1F5F9' } } : undefined;
      cell(r, 0).s = { font: { sz: 9, color: { rgb: '94A3B8' } }, border: box, alignment: { horizontal: 'center' }, fill: stripe };
      cell(r, 1).s = { font: { bold: true }, border: box, alignment: { horizontal: 'center' }, fill: stripe };
      cell(r, 2).s = { border: box, alignment: { horizontal: 'left' }, fill: stripe };
      parts.forEach((p, i) => { cell(r, 3 + i).s = { font: { bold: true, sz: 12 }, border: box, alignment: { horizontal: 'center' }, fill: { fgColor: { rgb: 'FFF9C4' } }, numFmt: '0.##' }; });
      if (parts.length) {
        const a = X.utils.encode_cell({ r, c: 3 }), b = X.utils.encode_cell({ r, c: 2 + parts.length });
        ws[X.utils.encode_cell({ r, c: cols - 1 })] = { t: 'n', f: `IF(COUNT(${a}:${b})=0,"",SUM(${a}:${b}))`, s: { font: { bold: true }, border: box, alignment: { horizontal: 'center' }, fill: stripe } };
      }
    }
    ws['!cols'] = [{ wch: 10 }, { wch: 7 }, { wch: 30 }, ...parts.map(() => ({ wch: 11 })), { wch: 9 }];
    ws['!rows'] = [{ hpt: 24 }, { hpt: 18 }, { hpt: 18 }, { hpt: 20 }, { hpt: 32 }];
    ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: HR - 1, c: 0 }, e: { r: last, c: cols - 1 } }) };
    return ws;
  }
  function keyOf(sh, name) { return { sheet: name, exam_id: sh.exam_id, subject_id: sh.subject_id, class: sh.class, section: sh.section, parts: sh.parts.map(p => p.id) }; }
  function writeBook(X, items, fileName) {
    const wb = X.utils.book_new();
    const used = new Set(), keys = [];
    items.forEach(sh => {
      let name = `${sh.subject_name} ${sheetTag(sh)}`.replace(/[\/\\?*\[\]:]/g, ' ').trim().slice(0, 28) || 'Sheet';
      let n = name, i = 2; while (used.has(n.toLowerCase())) n = name.slice(0, 26) + ' ' + (i++);
      used.add(n.toLowerCase());
      X.utils.book_append_sheet(wb, buildWorksheet(X, sh, sh === S.sheet), n);
      keys.push(keyOf(sh, n));
    });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([[JSON.stringify(keys)]]), '_key');
    wb.Workbook = { Sheets: items.map(() => ({ Hidden: 0 })).concat([{ Hidden: 1 }]) };
    X.writeFile(wb, fileName + '.xlsx');
  }
  async function downloadSheetXlsx() {
    if (!S.sheet) return;
    try { await ensureXlsx(); writeBook(window.XLSX, [S.sheet], safeFile(`${S.sheet.subject_name} ${sheetTag(S.sheet)} ${S.sheet.exam_name}`)); }
    catch (e) { S.B.toast(e.message || 'Could not make the Excel file.', 'error'); }
  }
  function downloadSheetCsv() {
    const sh = S.sheet; if (!sh) return;
    const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [['ID', 'Roll', 'Name', ...sh.parts.map(p => `${p.name} (${fmt(p.full)})`)].map(q).join(',')];
    sh.roster.forEach(stu => lines.push([stu.student_id, stu.roll, stu.student_name, ...sh.parts.map(p => curVal(stu, p.id))].map(q).join(',')));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = safeFile(`${sh.subject_name} ${sheetTag(sh)} ${sh.exam_name}`) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  async function downloadAllXlsx() {
    const jobs = homeRows().filter(r => !r.ex.locked).map(r => ({ exam_id: r.ex.exam_id, subject_id: r.sub.subject_id, class: r.sec.class, section: r.sec.section }));
    if (jobs.length > 80) return S.B.toast(`That is ${jobs.length} sheets. Pick a class (or search) first, so the file stays small.`, 'error');
    if (!jobs.length) return S.B.toast('Nothing to download.', 'error');
    S.B.toast(`Preparing ${jobs.length} sheet${jobs.length === 1 ? '' : 's'}…`, 'success');
    try {
      await ensureXlsx();
      const items = [];
      for (const j of jobs) {
        const res = await S.B.api('get_marks_sheet', j);
        if (res && res.result === 'success') { res.sheet.parts = res.sheet.parts.filter(p => p.open); if (res.sheet.parts.length) items.push(res.sheet); }
      }
      if (!items.length) return S.B.toast('Nothing to download.', 'error');
      writeBook(window.XLSX, items, safeFile('Marks sheets ' + new Date().toISOString().slice(0, 10)));
    } catch (e) { S.B.toast(e.message || 'Could not make the Excel file.', 'error'); }
  }

  // read one worksheet's rows against a sheet; returns what would change
  function compareRows(rows, sh) {
    const out = { changes: [], clears: [], problems: [], same: 0 };
    const h = rows.findIndex(r => r.some(c => /^(id|student id)$/i.test(String(c).trim())));
    if (h < 0) { out.problems.push('No heading row with an ID column was found.'); return out; }
    const head = rows[h].map(c => String(c).trim());
    const idCol = head.findIndex(c => /^(id|student id)$/i.test(c));
    const rollCol = head.findIndex(c => /^roll/i.test(c));
    const cols = sh.parts.map(p => head.findIndex(c => c.replace(/\s*\(.*$/, '').trim().toLowerCase() === p.name.toLowerCase()));
    sh.parts.forEach((p, i) => { if (cols[i] < 0) out.problems.push(`The ${p.name} column is missing, so ${p.name} was skipped.`); });
    const byId = new Map(sh.roster.map(s => [String(s.student_id), s]));
    const byRoll = new Map(sh.roster.map(s => [String(s.roll).trim(), s]));
    const seen = new Set();
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i];
      const id = String(r[idCol] == null ? '' : r[idCol]).trim();
      const roll = rollCol >= 0 ? String(r[rollCol] == null ? '' : r[rollCol]).trim() : '';
      if (!id && !roll && !r.some(c => String(c).trim() !== '')) continue;
      const stu = byId.get(id) || (!id ? byRoll.get(roll) : null);
      if (!stu) { out.problems.push(`Row ${i + 1}: ${id ? 'ID ' + id : 'Roll ' + roll} is not in this section.`); continue; }
      if (seen.has(stu.student_id)) { out.problems.push(`Row ${i + 1}: ${stu.student_name} appears twice.`); continue; }
      seen.add(stu.student_id);
      sh.parts.forEach((p, pi) => {
        if (cols[pi] < 0) return;
        const raw = ascii(r[cols[pi]]);
        const old = baseVal(stu, p.id);
        if (raw === '') { if (old !== '') out.clears.push({ stu, part: p, old, val: '' }); return; }
        const bad = checkVal(p, raw);
        if (bad) { out.problems.push(`${stu.student_name} · ${p.name}: “${raw}” — ${bad}.`); return; }
        if (num(raw) === num(old)) { out.same++; return; }
        out.changes.push({ stu, part: p, old, val: raw });
      });
    }
    return out;
  }

  function pickUpload() {
    let inp = document.getElementById('mkFile');
    if (!inp) { inp = document.createElement('input'); inp.type = 'file'; inp.id = 'mkFile'; inp.accept = '.xlsx,.xls,.csv,text/csv'; inp.style.display = 'none'; document.body.appendChild(inp); inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.value = ''; if (f) handleUpload(f); }); }
    inp.click();
  }
  async function handleUpload(file) {
    try {
      if (S.sheet && (dirtyCount() || S.saving)) await save(true);
      await ensureXlsx();
      const X = window.XLSX;
      let wb;
      if (/\.(csv|txt)$/i.test(file.name)) wb = X.read(new TextDecoder('utf-8').decode(await file.arrayBuffer()).replace(/^\uFEFF/, ''), { type: 'string' });
      else wb = X.read(await file.arrayBuffer(), { type: 'array' });
      const targets = [];
      if (wb.Sheets._key) {
        let keys = [];
        try { keys = JSON.parse(String(wb.Sheets._key.A1 && wb.Sheets._key.A1.v || '[]')); } catch (e) { /* damaged */ }
        keys.forEach(k => { if (wb.Sheets[k.sheet]) targets.push({ key: k, rows: X.utils.sheet_to_json(wb.Sheets[k.sheet], { header: 1, defval: '', raw: true }) }); });
        if (!targets.length) throw new Error('This file was not made by Marks Entry. Download a sheet, fill it in and upload that file.');
      } else if (S.sheet) {
        const name = wb.SheetNames.find(n => n !== '_key') || wb.SheetNames[0];
        targets.push({ key: { exam_id: S.sheet.exam_id, subject_id: S.sheet.subject_id, class: S.sheet.class, section: S.sheet.section }, rows: X.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true }) });
      } else throw new Error('Open the sheet first, then upload the CSV for it. (An Excel file downloaded from here finds its own sheet.)');
      S.B.toast('Reading the file…', 'success');
      const reviews = [];
      for (const t of targets) {
        const k = t.key;
        const res = await S.B.api('get_marks_sheet', { exam_id: k.exam_id, subject_id: k.subject_id, class: k.class, section: k.section });
        if (!res || res.result !== 'success') { reviews.push({ title: `${k.sheet || 'Sheet'}`, error: (res && res.message) || 'Could not open this sheet.' }); continue; }
        const sh = res.sheet; sh.parts = sh.parts.filter(p => p.open);
        if (sh.locked) { reviews.push({ title: `${sh.subject_name} · ${sheetTag(sh)}`, error: 'The exam is locked.' }); continue; }
        reviews.push({ title: `${sh.subject_name} · ${sheetTag(sh)}`, sh, cmp: compareRows(t.rows, sh) });
      }
      showUploadPreview(file.name, reviews);
    } catch (e) { S.B.toast(e.message || 'Could not read that file.', 'error'); }
  }
  function showUploadPreview(fileName, reviews) {
    const ov = document.createElement('div'); ov.className = 'mk-ov';
    let clear = false;
    const count = () => reviews.reduce((n, r) => n + (r.cmp ? r.cmp.changes.length + (clear ? r.cmp.clears.length : 0) : 0), 0);
    const draw = () => {
      const total = count();
      ov.innerHTML = `<div class="mk-box"><h3>Check before saving</h3><p>${esc(fileName)} — nothing is saved until you press Apply.</p>
        ${reviews.map(r => {
          if (r.error) return `<div style="margin-bottom:14px"><b>${esc(r.title)}</b><div style="color:#b91c1c;font-weight:800;font-size:13px">${esc(r.error)}</div></div>`;
          const c = r.cmp, list = c.changes.concat(clear ? c.clears : []);
          return `<div style="margin-bottom:16px"><b>${esc(r.title)}</b>
            <div style="font-size:12px;font-weight:800;color:#475569;margin:2px 0 6px">${list.length} will change · ${c.same} the same${c.problems.length ? ` · <span style="color:#b91c1c">${c.problems.length} problem${c.problems.length === 1 ? '' : 's'}</span>` : ''}${!clear && c.clears.length ? ` · ${c.clears.length} empty box${c.clears.length === 1 ? '' : 'es'} ignored` : ''}</div>
            ${list.length ? `<div style="max-height:190px;overflow:auto;border:1px solid #e2e8f0;border-radius:12px"><table style="width:100%;font-size:12px;border-collapse:collapse">${list.slice(0, 300).map(x => `<tr style="border-bottom:1px solid #f1f5f9"><td style="padding:5px 8px;font-weight:900;color:#64748b;width:40px">${esc(x.stu.roll)}</td><td style="padding:5px 8px;font-weight:800">${esc(x.stu.student_name)}</td><td style="padding:5px 8px;color:#64748b">${esc(x.part.name)}</td><td style="padding:5px 8px;text-align:right;font-weight:900"><span style="color:#94a3b8">${x.old === '' ? '—' : esc(x.old)}</span> → ${x.val === '' ? '<span style="color:#b91c1c">clear</span>' : esc(x.val)}</td></tr>`).join('')}</table></div>` : ''}
            ${c.problems.length ? `<div style="margin-top:6px;font-size:12px;font-weight:800;color:#b91c1c;max-height:110px;overflow:auto">${c.problems.slice(0, 40).map(p => '• ' + esc(p)).join('<br>')}${c.problems.length > 40 ? '<br>…' : ''}</div>` : ''}</div>`;
        }).join('')}
        <label class="mk-tg"><input type="checkbox" data-clr ${clear ? 'checked' : ''}><span>Also clear marks where the box in the file is empty<small>Off by default, so an upload never wipes marks by accident.</small></span></label>
        <div class="mk-bt"><button class="mk-btn" data-x="close">Cancel</button><button class="mk-btn pri" data-x="apply" ${total ? '' : 'disabled'}>Apply ${total} change${total === 1 ? '' : 's'}</button></div></div>`;
    };
    draw(); document.body.appendChild(ov);
    ov.addEventListener('change', e => { if (e.target.hasAttribute('data-clr')) { clear = e.target.checked; draw(); } });
    ov.addEventListener('click', async e => {
      if (e.target === ov) return ov.remove();
      const x = e.target.closest('[data-x]'); if (!x) return;
      if (x.dataset.x === 'close') return ov.remove();
      if (x.dataset.x !== 'apply') return;
      x.disabled = true; x.textContent = 'Saving…';
      let saved = 0, refused = 0;
      try {
        for (const r of reviews) {
          if (!r.cmp) continue;
          const list = r.cmp.changes.concat(clear ? r.cmp.clears : []);
          const entries = list.map(c => ({ student_id: c.stu.student_id, component_type_id: c.part.id, marks: c.val }));
          for (let i = 0; i < entries.length; i += 400) {
            const res = await S.B.api('save_marks_sheet', { exam_id: r.sh.exam_id, subject_id: r.sh.subject_id, class: r.sh.class, section: r.sh.section, entries: entries.slice(i, i + 400) });
            if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not save.');
            saved += res.saved || 0; refused += (res.refused || []).length;
          }
        }
        ov.remove();
        S.B.toast(`Saved ${saved} mark${saved === 1 ? '' : 's'}${refused ? `, ${refused} refused` : ''}.`, refused ? 'error' : 'success');
        if (S.sheet) openSheet({ exam_id: S.sheet.exam_id, subject_id: S.sheet.subject_id, class: S.sheet.class, section: S.sheet.section }); else loadHome();
      } catch (er) { x.disabled = false; x.textContent = 'Apply'; S.B.toast(er.message || 'Could not save.', 'error'); }
    });
  }

  window.CCPC_MARKS = { open, upload: handleUpload, _test: { buildWorksheet, compareRows, checkVal, ascii } };
})();
