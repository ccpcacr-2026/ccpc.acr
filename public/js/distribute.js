/* Lesson Distribution: spreads the syllabus over the real classes of a term.
   Tabs: My classes (planner) · Term calendars · Student groups · Subject links.
   Opened by loadDistributionView() in app.js: CCPCDistribute.mount(container, {tab, class_name, subject_part}).
   Every rule lives on the server (/api/distribute); this file only shows and sends. */
(function () {
  'use strict';
  if (window.CCPCDistribute) return;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, t) => (window.showToast ? window.showToast(m, t) : console.log(m));
  // One colour for a subject in every class: [strong, pale, text]. The main subjects are fixed, any other keeps the colour its name gives.
  const HUES = { green: ['#16a34a', '#dcfce7', '#14532d'], blue: ['#2563eb', '#dbeafe', '#1e3a8a'], orange: ['#ea580c', '#ffedd5', '#7c2d12'], violet: ['#7c3aed', '#ede9fe', '#4c1d95'], teal: ['#0d9488', '#ccfbf1', '#134e4a'],
    red: ['#dc2626', '#fee2e2', '#7f1d1d'], cyan: ['#0891b2', '#cffafe', '#164e63'], pink: ['#db2777', '#fce7f3', '#831843'], lime: ['#65a30d', '#ecfccb', '#365314'], indigo: ['#4f46e5', '#e0e7ff', '#312e81'], amber: ['#ca8a04', '#fef9c3', '#713f12'], slate: ['#64748b', '#e9eef5', '#334155'] };
  const SUBJECT_HUES = [[/^(bangla|amar boi)/, 'green'], [/^english/, 'blue'], [/^higher math/, 'amber'], [/math/, 'orange'], [/^(religion|islamic studies)/, 'violet'], [/^(science|general science)/, 'teal'], [/^bgs/, 'red'], [/^ict/, 'cyan'], [/^physics|practical phy/, 'indigo'], [/^chemistry|practical chem/, 'pink'], [/^biology|practical bio/, 'lime'],
    [/hw$|^(library|ps|games|sports|practical)$/, 'slate']];
  const hueOf = name => {
    const s = String(name || '').toLowerCase().trim(), hit = SUBJECT_HUES.find(([re]) => re.test(s)); if (hit) return HUES[hit[1]];
    const rest = ['amber', 'pink', 'indigo', 'lime', 'cyan']; let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return HUES[rest[h % rest.length]];
  };
  const dot = name => `<span aria-hidden="true" style="display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:.4rem;background:${hueOf(name)[0]}"></span>`;
  const phone = () => window.matchMedia('(max-width: 767px)').matches;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dt = d => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00Z'); return isNaN(x) ? String(d) : `${DAY[x.getUTCDay()]} ${x.getUTCDate()} ${MON[x.getUTCMonth()]}`; };
  const dtl = d => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00Z'); return isNaN(x) ? String(d) : `${x.getUTCDate()} ${MON[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
  const period = p => String(p || '').replace('/junior tiffin', ' (junior tiffin)').replace('/senior tiffin', ' (senior tiffin)');
  const portionText = l => l && l.portion === 'start' ? ' (first part)' : l && l.portion === 'rest' ? ' (continued)' : '';
  const STATE = { planned: ['Planned', 'ok'], held: ['Held', 'warn'], added: ['+ Next', 'info'], reserve: ['Reserve', 'mute'], spare: ['Spare', 'mute'], taught: ['Taught', 'ok'] };

  const css = `
  .ds{max-width:1180px;margin:0 auto;padding:1rem 0 4rem;color:#334155}
  .ds *{box-sizing:border-box}
  .ds-bar{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-bottom:1rem}
  .ds-seg{display:inline-flex;background:#eef2f7;border-radius:12px;padding:3px;max-width:100%;overflow-x:auto}
  .ds-seg button{border:0;background:transparent;border-radius:10px;padding:.45rem .9rem;font-size:13px;font-weight:700;color:#64748b;cursor:pointer;min-height:38px;white-space:nowrap}
  .ds-seg button.on{background:#fff;color:#1d4ed8;box-shadow:0 1px 3px rgba(15,23,42,.12)}
  .ds select,.ds input,.ds textarea{border:1px solid #e2e8f0;border-radius:10px;background:#fff;color:#0f172a;font:inherit;font-size:14px;padding:.5rem .65rem;min-width:0;max-width:100%}
  .ds input:focus,.ds select:focus,.ds textarea:focus,.ds button:focus-visible{outline:2px solid #2563eb;outline-offset:1px}
  .ds-h{font-size:12px;font-weight:800;color:#64748b;margin:1.25rem 0 .5rem}
  .ds-grid{display:grid;gap:.65rem;grid-template-columns:repeat(auto-fill,minmax(270px,1fr))}
  .ds-card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:.85rem;display:flex;flex-direction:column;gap:.55rem;min-width:0}
  .ds-card h4{margin:0;font-size:14px;font-weight:800;color:#0f172a;overflow-wrap:anywhere}
  .ds-sub{font-size:12px;font-weight:600;color:#64748b;line-height:1.45}
  .ds-btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;border:1px solid #e2e8f0;background:#fff;color:#334155;border-radius:12px;padding:.55rem .95rem;font-size:13px;font-weight:700;cursor:pointer;min-height:44px}
  .ds-btn:hover{background:#f8fafc}
  .ds-btn.pri{background:#2563eb;border-color:#2563eb;color:#fff} .ds-btn.pri:hover{background:#1d4ed8}
  .ds-btn.warn{background:#fff7ed;border-color:#fed7aa;color:#9a3412}
  .ds-btn.bad{color:#b91c1c;border-color:#fecaca;background:#fff}
  .ds-btn:disabled{opacity:.5;cursor:default}
  .ds-btn.sm{min-height:38px;padding:.35rem .75rem;font-size:12px;border-radius:10px}
  .ds-panel{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:1rem;margin-bottom:.9rem}
  .ds-panel h3{margin:0 0 .2rem;font-size:16px;font-weight:800;color:#0f172a}
  .ds-f{display:grid;gap:.75rem;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin:.8rem 0}
  .ds-f label{display:flex;flex-direction:column;gap:.3rem;font-size:11px;font-weight:800;color:#64748b}
  .ds-chip{display:inline-block;font-size:11px;font-weight:800;border-radius:999px;padding:.2rem .6rem;white-space:nowrap}
  .ds-chip.ok{background:#dcfce7;color:#166534} .ds-chip.warn{background:#fef3c7;color:#92400e} .ds-chip.info{background:#dbeafe;color:#1e40af}
  .ds-chip.mute{background:#f1f5f9;color:#64748b} .ds-chip.bad{background:#fee2e2;color:#991b1b}
  .ds-note{font-size:12px;font-weight:600;color:#64748b;line-height:1.5}
  .ds-err{font-size:13px;font-weight:600;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:.6rem .75rem;margin:.75rem 0}
  .ds-warn{font-size:13px;font-weight:600;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:.6rem .75rem;margin:.75rem 0}
  .ds-good{font-size:13px;font-weight:600;color:#166534;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:.6rem .75rem;margin:.75rem 0}
  .ds-stats{display:grid;gap:.5rem;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));margin:.8rem 0}
  .ds-stat{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:.55rem .7rem}
  .ds-stat b{display:block;font-size:20px;color:#0f172a;line-height:1.1} .ds-stat span{font-size:11px;font-weight:700;color:#64748b}
  .ds-split{display:grid;gap:1rem;grid-template-columns:minmax(0,340px) minmax(0,1fr);align-items:start}
  .ds-side{position:sticky;top:.5rem}
  .ds-ch{border:1px solid #e2e8f0;border-radius:14px;background:#fff;margin-bottom:.5rem;overflow:hidden}
  .ds-ch>summary{display:flex;gap:.6rem;align-items:center;padding:.6rem .7rem;cursor:pointer;min-height:48px;list-style:none;font-size:13px;font-weight:700;color:#0f172a}
  .ds-ch>summary::-webkit-details-marker{display:none}
  .ds-ch input[type=checkbox]{width:22px;height:22px;flex:none}
  .ds-ch .nm{flex:1;min-width:0;overflow-wrap:anywhere}
  .ds-ch .ls{border-top:1px solid #f1f5f9;padding:.3rem .7rem .6rem}
  .ds-ls{display:flex;gap:.55rem;align-items:flex-start;padding:.4rem 0;font-size:13px;min-height:40px}
  .ds-ls input{width:20px;height:20px;flex:none;margin-top:1px}
  .ds-day{font-size:11px;font-weight:800;color:#64748b;margin:.9rem 0 .35rem;text-transform:uppercase;letter-spacing:.04em}
  .ds-cell{display:grid;grid-template-columns:96px minmax(0,1fr) auto;grid-template-areas:'w x c' 'b b b';gap:.5rem .6rem;align-items:center;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:.55rem .7rem;margin-bottom:.4rem}
  .ds-cell.past{background:#f8fafc;opacity:.85} .ds-cell.today{border-color:#93c5fd;box-shadow:0 0 0 2px #dbeafe}
  .ds-cell .when{font-size:12px;font-weight:800;color:#0f172a} .ds-cell .when small{display:block;font-size:11px;font-weight:600;color:#64748b}
  .ds-cell .what{font-size:13px;font-weight:600;color:#0f172a;min-width:0;overflow-wrap:anywhere}
  .ds-cell .what i{font-style:normal;color:#64748b;font-size:11px;display:block;font-weight:600}
  .ds-cell .when{grid-area:w}.ds-cell .what{grid-area:x}.ds-cell .st{grid-area:c;justify-self:end}.ds-cell .bt{grid-area:b}
  .ds-cell .act{display:flex;align-items:center;gap:.35rem;flex-wrap:wrap;justify-content:flex-end}
  .ds-cell select{max-width:210px}
  .ds-table{width:100%;border-collapse:collapse;font-size:13px} .ds-table th{font-size:11px;font-weight:800;color:#94a3b8;text-align:left;padding:.4rem .5rem;border-bottom:1px solid #e2e8f0} .ds-table td{padding:.5rem;border-bottom:1px solid #f1f5f9;vertical-align:top}
  .ds-term{border:1px solid #e2e8f0;border-radius:14px;padding:.7rem;margin-bottom:.6rem;background:#f8fafc}
  .ds-term .g{display:grid;gap:.55rem;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
  .ds-term label{display:flex;flex-direction:column;gap:.25rem;font-size:11px;font-weight:800;color:#64748b}
  .ds-pick{display:flex;flex-wrap:wrap;gap:.4rem}
  .ds-pick label{display:inline-flex;gap:.4rem;align-items:center;border:1px solid #e2e8f0;border-radius:10px;padding:.4rem .7rem;font-size:13px;font-weight:700;color:#334155;background:#fff;cursor:pointer;min-height:42px}
  .ds-pick input{width:18px;height:18px}
  .ds-sheet{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:90;display:flex;align-items:flex-end;justify-content:center}
  .ds-sheet>div{background:#fff;width:100%;max-width:520px;border-radius:20px 20px 0 0;padding:1rem;max-height:86vh;overflow:auto}
  .ds-foot{position:sticky;bottom:0;display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;background:rgba(248,250,252,.97);border:1px solid #e2e8f0;border-radius:16px;padding:.6rem;margin-top:.75rem;z-index:5}
  .ds-foot .n{flex:1;min-width:150px;font-size:12px;font-weight:700;color:#475569}
  .ds-pr-desk{display:block}.ds-pr-phone{display:none}
  .ds-pr-card{border:1px solid #e2e8f0;border-radius:14px;background:#fff;padding:.65rem .75rem;margin-bottom:.5rem}
  .ds-pr-card b{color:#0f172a;font-size:14px} .ds-pr-card .m{font-size:12px;font-weight:600;color:#64748b;margin:.15rem 0}
  .ds-more{display:none}
  .ds-opts{display:grid;gap:.5rem;margin:.8rem 0 .2rem}
  .ds-opt{display:grid;grid-template-columns:auto minmax(0,1fr);gap:.1rem .7rem;align-items:center;text-align:left;border:1.5px solid #e2e8f0;border-radius:14px;background:#fff;padding:.6rem .75rem;cursor:pointer;font:inherit;color:#334155;min-height:60px}
  .ds-opt[aria-checked=true]{border-color:#2563eb;background:#eff6ff}.ds-opt:disabled{cursor:default;opacity:.7}
  .ds-opt .n{grid-row:1/3;font-size:24px;font-weight:800;color:#0f172a;min-width:2ch;text-align:center;font-variant-numeric:tabular-nums}
  .ds-opt b{font-size:13px;color:#0f172a}.ds-opt small{font-size:12px;font-weight:600;color:#64748b;line-height:1.4}
  .ds-who{font-size:11px;font-weight:800;color:#1e40af}
  .ds-cell.open-slot{border-style:dashed;background:#fbfdff}
  .ds-partners{margin-top:1.4rem;font-size:13px;line-height:1.7;color:#334155}
  @media(max-width:900px){.ds-split{grid-template-columns:1fr}.ds-side{position:static}}
  @media(max-width:767px){
    .ds-grid{grid-template-columns:1fr}.ds-f{grid-template-columns:1fr}
    .ds-cell{grid-template-columns:1fr auto;grid-template-areas:'w c' 'x x' 'b b'}.ds-cell .bt{display:grid;grid-template-columns:1fr 1fr;gap:.4rem}.ds-cell .bt .ds-btn{min-width:0;width:100%}
    .ds-btn{min-height:46px}
    .ds-sheet>div{max-width:none}
    .ds-pr-desk{display:none}.ds-pr-phone{display:block}
    .ds-seg{flex-wrap:wrap;overflow:visible}#view-container .ds-seg button{flex:1 0 auto;min-height:44px}
    #view-container .ds .ds-btn.sm{min-height:44px;min-width:44px}
    #view-container .ds .ds-btn:not(.sm){min-height:46px}
    #view-container .ds select,#view-container .ds input:not([type=checkbox]):not([type=radio]),#view-container .ds textarea{font-size:16px!important;min-height:44px}
    .ds-stats{grid-template-columns:repeat(4,minmax(0,1fr))}.ds-stat{padding:.45rem .4rem}.ds-stat b{font-size:17px}
    .ds-split{display:flex;flex-direction:column;align-items:stretch}.ds-split>[data-main]{display:contents}.ds-split [data-result]{order:-1}
    .ds-more{display:inline-flex}.ds-cell .bt{display:none}.ds-cell.open .bt{display:grid}
    .ds-sylch>summary{flex-wrap:wrap}.ds-sylch>summary .nm{flex-basis:100%}.ds-sylch>summary select{flex:1}
    .ds-ls.ds-syls>span:first-child{flex-basis:100%!important}
    .ds-cell .st{align-self:center}.ds-ls.ds-syls>select{flex:1;min-width:0}
  }`;

  let root = null, boot = null, tab = 'mine', mine = null, links = null, busy = false;
  let pl = null;                                           // planner state

  async function call(action, payload) {
    const me = window.APP_USER && window.APP_USER.user_id;
    const res = await fetch('/api/distribute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, user_id: me, payload: payload || {} }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.result !== 'success') throw new Error(j.message || 'Something went wrong. Please try again.');
    return j;
  }
  const page = html => { root.innerHTML = '<style>' + css + '</style><div class="ds">' + html + '</div>'; return root.querySelector('.ds'); };
  const on = (el, sel, ev, fn) => el.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(n, e)));
  const loading = () => page('<p class="ds-note" style="padding:3rem 0;text-align:center">Loading…</p>');
  const fail = e => { console.error('[distribute]', e && e.stack || e); return failPage(e); };
  const failPage = e => page(`<div class="ds-err">${esc(e.message || e)}</div><button type="button" class="ds-btn" data-go="mine">Back</button>`).querySelector('[data-go]').addEventListener('click', () => go('mine'));
  async function guard(btn, fn) {
    if (busy) return; busy = true; if (btn) btn.disabled = true;
    try { await fn(); } catch (e) { toast(e.message || String(e), 'error'); } finally { busy = false; if (btn && btn.isConnected) btn.disabled = false; }
  }

  // ── frame: the tabs ───────────────────────────────────────────────────────
  function frame(inner) {
    const mgr = boot && boot.me.manager;
    const roles = (boot && boot.me.roles) || [], admin = roles.includes('Admin'), approver = admin || roles.includes('Cord') || roles.includes('Class Cord');
    const tabs = [['mine', 'My classes'], ['syllabus', 'Syllabus'], ...(approver ? [['approvals', 'Approvals']] : []), ...(admin ? [['approvers', 'Approvers']] : []), ...(mgr ? [['calendars', 'Term calendars'], ['groups', 'Student groups']] : []), ['links', 'Subject links'], ['print', 'Print plan']];
    const el = page(`<div class="ds-bar"><div class="ds-seg" role="tablist">${tabs.map(([k, n]) => `<button type="button" role="tab" class="${tab === k ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('')}</div></div>${inner}`);
    on(el, '[data-tab]', 'click', b => go(b.dataset.tab));
    return el;
  }
  function go(t, arg) {
    tab = t;
    if (t === 'mine') return drawMine();
    if (t === 'syllabus') return arg ? openSyllabus(arg) : drawSyllabusPick();
    if (t === 'approvals') return drawApprovals();
    if (t === 'approvers') return drawApprovers();
    if (t === 'calendars') return drawCalendars(arg);
    if (t === 'groups') return drawGroups(arg);
    if (t === 'links') return drawLinks();
    if (t === 'print') return drawPrint();
    if (t === 'plan') return openPlanner(arg);
  }

  // ── Syllabus: what is taught, in which order and term; approved by the class's Cord ──
  let sy = null;
  const SY = { new: ['Not saved yet', 'mute'], draft: ['Draft', 'mute'], submitted: ['Waiting for approval', 'warn'], approved: ['Approved', 'ok'], returned: ['Returned', 'bad'] };
  async function drawSyllabusPick() {
    loading();
    let list;
    try { list = (await call('syllabus_classes')).groups; } catch (e) { return fail(e); }
    // as the routine has them: a class, its versions with their sections, and the routine's own subject names
    const byGrade = new Map(); list.forEach(g => (byGrade.get(g.grade) || byGrade.set(g.grade, []).get(g.grade)).push(g));
    const btn = (g, s) => {
      const [strong, pale, ink] = hueOf(s.name);
      return `<button type="button" class="ds-btn" style="${phone() ? 'min-height:44px;width:100%;' : ''}color:${ink};border-color:${strong};${s.book ? `background:${pale}` : 'border-style:dashed;background:#fff'}" data-open="${esc([g.grade, s.name, g.version].join('|'))}" title="${esc(s.book || 'No book linked yet')}">${dot(s.name)}${esc(s.name)}</button>`;
    };
    const box = phone() ? 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem' : 'display:flex;gap:.5rem;flex-wrap:wrap';
    const group = (g, many) => `<div style="margin:.35rem 0 .75rem"><div class="ds-note" style="margin-bottom:.35rem">${many || g.version ? esc(g.version || 'Bangla Version') + ' · ' : ''}${plural(g.sections.length, 'section')}: ${esc(g.sections.map(s => s.replace(g.grade + '-', '')).join(', '))}</div>
      <div style="${box}">${g.subjects.map(s => btn(g, s)).join('')}</div></div>`;
    const el = frame(`<p class="ds-note">Pick a class and subject to set which lessons are taught, their order and their term. The subjects are the ones in the class routine. A dashed one has no book linked yet.</p>
      ${byGrade.size ? [...byGrade].map(([g, gs]) => `<div class="ds-h">${/^nur/i.test(g) ? 'Nursery' : 'Class ' + esc(g)}</div>${gs.map(x => group(x, gs.length > 1)).join('')}`).join('') : '<p class="ds-note">No class and subject to show yet.</p>'}`);
    on(el, '[data-open]', 'click', b => { const [grade, subject_part, version] = b.dataset.open.split('|'); openSyllabus({ grade, subject_part, version }); });
  }
  async function openSyllabus(a) {
    tab = 'syllabus'; loading();
    try { const r = await call('syllabus_get', a); sy = Object.assign(r, { dirty: false }); } catch (e) { return fail(e); }
    drawSyllabus();
  }
  const chaptersOfItems = () => { const m = new Map(); sy.items.forEach(i => (m.get(i.c) || m.set(i.c, []).get(i.c)).push(i)); return [...m.values()]; };
  function drawSyllabus() {
    const open = new Set([...root.querySelectorAll('[data-sc][open]')].map(d => d.dataset.sc));
    const edit = sy.may_edit, [label, tone] = SY[sy.status] || SY.new, dis = edit ? '' : 'disabled';
    const termOptions = v => `<option value="" ${v === null ? 'selected' : ''}>No term yet</option>${sy.terms.map(t => `<option value="${t.id}" ${v === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}<option value="0" ${v === 0 ? 'selected' : ''}>Leave out</option>`;
    const head = `<div class="ds-bar"><button type="button" class="ds-btn sm" data-back>&larr; All syllabi</button><b style="font-size:15px;color:#0f172a">Class ${esc(sy.grade)} · ${esc(sy.subject_part)}${sy.version ? ' (English Version)' : ''}</b><span class="ds-chip ${tone}">${label}</span>
      ${sy.calendars.length > 1 ? `<select aria-label="Term calendar" data-cal>${sy.calendars.map(c => `<option value="${c.id}" ${c.id === sy.calendar_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}</div>`;
    let body;
    if (!sy.linked) body = '<div class="ds-warn">Link this subject to its book first (Subject links).</div>';
    else if (!sy.calendar_id) body = `<div class="ds-warn">There is no term calendar for class ${esc(sy.grade)} in session ${esc(sy.session)} yet. Cord, VP or Admin make it in Term calendars.</div>`;
    else if (!sy.items.length) body = '<div class="ds-warn">This book has no lesson plans or syllabus chapters yet.</div>';
    else {
      const chapters = chaptersOfItems();
      const arrows = (kind, key, i, len) => edit ? `<span style="display:inline-flex;gap:.25rem;flex:none"><button type="button" class="ds-btn sm" data-${kind}="${key}|-1" ${i ? '' : 'disabled'} aria-label="Move up">&uarr;</button><button type="button" class="ds-btn sm" data-${kind}="${key}|1" ${i < len - 1 ? '' : 'disabled'} aria-label="Move down">&darr;</button></span>` : '';
      body = `${sy.note ? `<div class="ds-err">Returned by ${esc(sy.decided_by)}: ${esc(sy.note)}</div>` : ''}
        ${sy.status === 'approved' ? `<div class="ds-good">Approved by ${esc(sy.decided_by)}. A change needs a new approval; until then this version stays in use.</div>` : ''}
        <div class="ds-stats">${sy.terms.map(t => { const n = sy.items.filter(i => i.t === t.id).length; return `<div class="ds-stat"><b>${n}</b><span>${esc(t.name)} · ${plural(t.classes, 'class', 'classes')}${n > t.classes ? ' · too many' : ''}</span></div>`; }).join('')}</div>
        <div class="ds-note" style="margin:.5rem 0">Lessons are taught from top to bottom. Approver: ${sy.approvers.length ? esc(sy.approvers.join(', ')) : 'any Cord'}, or Admin.</div>
        ${chapters.map((list, ci) => { const terms = new Set(list.map(i => i.t)); return `<details class="ds-ch ds-sylch" data-sc="${list[0].c}"><summary>
            <span class="nm">${ci + 1}. ${esc(list[0].chapter)}<br><span class="ds-note">${plural(list.length, 'lesson')}${list.some(i => i.options && !i.by) ? ' · <b style="color:#991b1b">choose a plan</b>' : ''}</span></span>
            <select data-cterm="${list[0].c}" aria-label="Term for the chapter" ${dis}>${terms.size > 1 ? '<option selected disabled>Several terms</option>' : ''}${termOptions(terms.size > 1 ? undefined : list[0].t)}</select>${arrows('cmove', list[0].c, ci, chapters.length)}
          </summary><div class="ls">${list.map((i, li) => `<div class="ds-ls ds-syls" style="flex-wrap:wrap"><span style="flex:1;min-width:180px">${li + 1}. ${esc(i.topic)}</span>
            ${i.options ? `<select data-by="${i.c}:${i.n}" aria-label="Whose lesson plan" ${dis}><option value="" ${i.by ? '' : 'selected'} disabled>Two plans: choose</option>${i.options.map(o => `<option value="${esc(o.by)}" ${i.by === o.by ? 'selected' : ''}>${esc(o.name)}: ${esc(o.topic)}</option>`).join('')}</select>` : ''}
            <select data-lterm="${i.c}:${i.n}" aria-label="Term for the lesson" ${dis}>${termOptions(i.t)}</select>${arrows('lmove', i.c + ':' + i.n, li, list.length)}</div>`).join('')}</div></details>`; }).join('')}
        <div class="ds-foot">
          ${edit ? `<button type="button" class="ds-btn sm" data-split>Divide over the terms</button><button type="button" class="ds-btn sm" data-draft>Save draft</button><button type="button" class="ds-btn pri" data-send>Send for approval</button>` : ''}
          ${sy.may_approve ? '<button type="button" class="ds-btn pri" data-approve>Approve</button><button type="button" class="ds-btn" data-return>Return</button>' : ''}</div>`;
    }
    const el = page(head + '<div data-same></div>' + body);
    const sameBox = el.querySelector('[data-same]'), at = sy;
    const paintSame = () => sameHtml(sameBox, at.same, { grade: at.grade, subject_part: at.subject_part, version: at.version }, async () => { if (at.dirty) { at.same = null; toast('Save your draft, then open this page again to see the chapters joined.'); sameBox.innerHTML = ''; } else await openSyllabus(here()); });
    if (at.same) paintSame(); else if (edit && at.linked && at.items.length && at.same === undefined) { at.same = null; call('chapters_check', { grade: at.grade, subject_part: at.subject_part, version: at.version }).then(r => { at.same = r; if (sy === at) { const b = root.querySelector('[data-same]'); if (b === sameBox) paintSame(); else drawSyllabus(); } }).catch(() => {}); }
    open.forEach(id => { const d = el.querySelector(`[data-sc="${id}"]`); if (d) d.open = true; });
    const again = () => { sy.dirty = true; drawSyllabus(); };
    const here = () => ({ grade: sy.grade, subject_part: sy.subject_part, session: sy.session, calendar_id: sy.calendar_id, version: sy.version });
    on(el, '[data-back]', 'click', () => go('syllabus'));
    on(el, '[data-cal]', 'change', s => openSyllabus(Object.assign(here(), { calendar_id: Number(s.value) })));
    el.querySelectorAll('summary select, summary button').forEach(n => n.addEventListener('click', e => e.stopPropagation()));
    const item = key => sy.items.find(i => i.c + ':' + i.n === key), term = v => (v === '' ? null : Number(v));
    on(el, '[data-cterm]', 'change', s => { sy.items.forEach(i => { if (i.c === Number(s.dataset.cterm)) i.t = term(s.value); }); again(); });
    on(el, '[data-lterm]', 'change', s => { item(s.dataset.lterm).t = term(s.value); again(); });
    on(el, '[data-by]', 'change', s => { const i = item(s.dataset.by); i.by = s.value; i.topic = i.options.find(o => o.by === s.value).topic; again(); });
    on(el, '[data-cmove]', 'click', (b, e) => {
      e.preventDefault();
      const [id, d] = b.dataset.cmove.split('|').map(Number), ch = chaptersOfItems(), at = ch.findIndex(l => l[0].c === id), to = at + d;
      if (to < 0 || to >= ch.length) return; [ch[at], ch[to]] = [ch[to], ch[at]]; sy.items = ch.flat(); again();
    });
    on(el, '[data-lmove]', 'click', b => {
      const [key, d] = b.dataset.lmove.split('|'), at = sy.items.findIndex(i => i.c + ':' + i.n === key), to = at + Number(d);
      if (to < 0 || to >= sy.items.length || sy.items[to].c !== sy.items[at].c) return; [sy.items[at], sy.items[to]] = [sy.items[to], sy.items[at]]; again();
    });
    const act = (sel, fn) => on(el, sel, 'click', b => guard(b, fn));
    act('[data-split]', async () => { sy.items = (await call('syllabus_split', Object.assign(here(), { items: sy.items }))).items.map(i => i); again(); });
    const save = async submit => {
      await call('syllabus_save', Object.assign(here(), { items: sy.items, submit }));
      toast(submit ? 'Sent for approval.' : 'Draft saved.', 'success'); await openSyllabus(here());
    };
    act('[data-draft]', () => save(false));
    act('[data-send]', () => save(true));
    const decide = async approve => {
      if (sy.dirty) return toast('Save or reload your changes first.', 'error');
      const note = approve ? '' : window.prompt('What needs to change?', ''); if (note === null) return;
      await call('syllabus_decide', { id: sy.id, approve, note }); toast(approve ? 'Approved.' : 'Returned.', 'success'); await openSyllabus(here());
    };
    act('[data-approve]', () => decide(true));
    act('[data-return]', () => decide(false));
  }
  async function drawApprovals() {
    loading();
    let r; try { r = await call('approvals_list'); } catch (e) { return fail(e); }
    const el = frame(`<div class="ds-h">Waiting for your approval</div>${r.waiting.length ? `<div class="ds-grid">${r.waiting.map((w, i) => `<div class="ds-card"><div><h4>${dot(w.subject_part)}Class ${esc(w.grade)} · ${esc(w.subject_part)}</h4><div class="ds-sub">Session ${esc(w.session)} · sent by ${esc(w.by_name)}</div></div><button type="button" class="ds-btn pri" data-look="${i}">Look and decide</button></div>`).join('')}</div>` : '<p class="ds-note">Nothing is waiting.</p>'}`);
    on(el, '[data-look]', 'click', b => { const w = r.waiting[Number(b.dataset.look)]; openSyllabus({ grade: w.grade, subject_part: w.subject_part, version: w.version, session: w.session, calendar_id: w.calendar_id }); });
  }
  async function drawApprovers() {
    loading();
    let r; try { r = await call('approvers_get'); } catch (e) { return fail(e); }
    const el = frame(`<p class="ds-note">Choose who approves each class's syllabus. A class with nobody chosen can be approved by any Cord. Admin can always approve.</p>
      ${r.people.length ? '' : '<div class="ds-warn">Give someone the Cord or Class Cord role in Users &amp; Access first.</div>'}
      ${r.grades.map(g => `<details class="ds-ch"><summary><span class="nm">Class ${esc(g)}<br><span class="ds-note">${esc(r.chosen.filter(c => c.grade === g).map(c => (r.people.find(p => p.id === c.user_id) || {}).name || c.user_id).join(', ') || 'Any Cord')}</span></span></summary>
        <div class="ls">${r.people.map(p => `<label class="ds-ls"><input type="checkbox" data-who="${esc(g)}" value="${esc(p.id)}" ${r.chosen.some(c => c.grade === g && c.user_id === p.id) ? 'checked' : ''}><span>${esc(p.name)} <span class="ds-chip mute">${esc(p.roles.join(', '))}</span></span></label>`).join('')}
        <button type="button" class="ds-btn pri sm" data-keep="${esc(g)}">Save class ${esc(g)}</button></div></details>`).join('')}`);
    on(el, '[data-keep]', 'click', b => guard(b, async () => {
      const g = b.dataset.keep, ids = [...el.querySelectorAll('[data-who]:checked')].filter(i => i.dataset.who === g).map(i => i.value);
      await call('approvers_save', { grade: g, user_ids: ids }); toast('Saved.', 'success'); await drawApprovers();
    }));
  }

  // ── My classes ────────────────────────────────────────────────────────────
  async function drawMine() {
    loading();
    try { mine = await call('my_classes'); } catch (e) { return fail(e); }
    const byClass = new Map();
    mine.classes.forEach(c => { const k = c.grade; (byClass.get(k) || byClass.set(k, []).get(k)).push(c); });
    const el = frame(`
      ${mine.classes.length ? '' : '<p class="ds-note">You are not in the class routine yet, so there is nothing to plan. Cord or Admin can add you from Routine.</p>'}
      ${[...byClass.entries()].map(([g, list]) => `<div class="ds-h">Class ${esc(g)}</div><div class="ds-grid">${list.map(c => `
        <div class="ds-card"><div><h4>${dot(c.subject_part)}${esc(c.class_name)} · ${esc(c.subject_part)}</h4>
          <div class="ds-sub">${plural(c.periods, 'period')} a week${c.link ? ' · ' + esc(c.link.book) + ' (' + esc(String(c.link.version).replace(' Version', '')) + ')' : ''}</div>${c.proposal === 'answer' ? '<span class="ds-chip bad">Needs your OK</span>' : c.proposal ? '<span class="ds-chip warn">Waiting for partner</span>' : ''}</div>
          ${c.link ? '' : '<div class="ds-warn" style="margin:0">Not linked to a book yet.</div>'}
          <button type="button" class="ds-btn ${c.link ? 'pri' : ''}" data-plan="${esc(c.class_name)}|${esc(c.subject_part)}">${c.link ? 'Plan lessons' : 'Link book and plan'}</button>
        </div>`).join('')}</div>`).join('')}
      ${Object.keys(mine.partners || {}).length ? `<div class="ds-partners"><b>Partners by class</b><br>${Object.entries(mine.partners).map(([g, subs]) => `<div><b>${esc(g)}</b>: ${Object.entries(subs).map(([n, names]) => `${esc(n)} - ${esc(names.join(', '))}`).join(' · ')}</div>`).join('')}</div>` : ''}`);
    on(el, '[data-plan]', 'click', b => { const [c, s] = b.dataset.plan.split('|'); openPlanner({ class_name: c, subject_part: s }); });
  }

  // ── the planner ───────────────────────────────────────────────────────────
  async function openPlanner(a, session) {
    loading();
    try {
      const ctx = await call('plan_context', { class_name: a.class_name, subject_part: a.subject_part, session });
      pl = { ctx, term: null, sel: {}, owners: {}, ai: {}, scope: 'shared', reserve: 0, mode: 'even', preview: null, plan: null, carried: null, error: '', mineSel: {}, view: 'all', by: 'class',
        teacher: ctx.partners.some(p => p.id === ctx.me) ? ctx.me : (ctx.partners[0] || {}).id };
      const t = ctx.terms.find(x => !(x.end_date < ctx.today)) || ctx.terms[0];
      pl.term = t ? t.id : null;
      initSel(); drawPlanner();
      if (t && t.schedule) loadPlan(t.schedule.id);
      checkSame();
    } catch (e) { fail(e); }
  }
  function termOf() { return pl.ctx.terms.find(t => t.id === pl.term); }
  function initSel() {
    pl.sel = {}; pl.owners = {}; pl.ai = {}; pl.preview = null;
    const t = termOf();
    pl.ctx.chapters = (t && t.chapters) || [];
    pl.ctx.chapters.forEach(c => { pl.sel[c.id] = 'all'; }); pl.reserve = t ? Math.max(0, Math.ceil(t.classes * 0.1)) : 0;
    if (t && t.schedule) { pl.reserve = t.schedule.reserve_count; pl.mode = t.schedule.mode || 'even'; pl.scope = t.schedule.scope || 'shared'; }
    // a saved plan opens with the chapters, lessons and owners it was saved with
    if (t && t.schedule && (t.schedule.tracks || []).some(x => (x.lesson_keys || []).length)) {
      const seen = new Map(), who = new Map();
      t.schedule.tracks.forEach(tr => (tr.lesson_keys || []).forEach(k => {
        (seen.get(k.curriculum_id) || seen.set(k.curriculum_id, new Set()).get(k.curriculum_id)).add(k.lecture_number);
        if (tr.teacher_id) (who.get(k.curriculum_id) || who.set(k.curriculum_id, new Set()).get(k.curriculum_id)).add(tr.teacher_id);
      }));
      pl.ctx.chapters.forEach(c => { const o = who.get(c.id); if (o && seen.get(c.id)) pl.owners[c.id] = o.size > 1 ? 'both' : [...o][0]; });
    }
    if (pl.scope === 'mine' && pl.ctx.partners.length < 2) pl.scope = 'shared';
    mineStart();
    autoOwners();
  }

  // ── only one teacher's own classes ──
  const leftOf = id => { const x = (termOf().partners || []).find(p => p.id === id); return x ? (x.left == null ? x.classes : x.left) : 0; };
  // lessons the partners already have in plans of their own: 'chapter:lesson' -> [teacher ids]
  function taken() {
    const t = termOf(), out = new Map();
    if (t && t.schedule && t.schedule.scope !== 'shared') (t.schedule.tracks || []).forEach(tr => { if (tr.teacher_id && tr.teacher_id !== pl.teacher && pl.ctx.partners.some(p => p.id === tr.teacher_id)) (tr.lesson_keys || []).forEach(k => { const key = k.curriculum_id + ':' + k.lecture_number; (out.get(key) || out.set(key, []).get(key)).push(tr.teacher_id); }); });
    return out;
  }
  const setSel = keep => { pl.mineSel = {}; pl.ctx.chapters.forEach(c => { const l = c.lessons.filter(x => keep(c, x)).map(x => x.n); if (l.length) pl.mineSel[c.id] = l; }); };
  // my fair part of the chapters, by the classes each partner still has
  function myShare() {
    const ps = pl.ctx.partners, tot = ps.reduce((n, p) => n + leftOf(p.id), 0) || 1, all = pl.ctx.chapters.reduce((n, c) => n + c.lessons.length, 0), mine = new Set();
    let edge = 0, at = 0, i = 0; const ends = ps.map(p => (edge += leftOf(p.id) / tot * all));
    pl.ctx.chapters.forEach(c => { while (i < ps.length - 1 && at + c.lessons.length / 2 > ends[i]) i++; if (ps[i] && ps[i].id === pl.teacher) mine.add(c.id); at += c.lessons.length; });
    return mine;
  }
  function mineStart() {
    const t = termOf(); pl.mineSel = {}; if (!t) return;
    const own = t.schedule && (t.schedule.tracks || []).find(x => x.teacher_id === pl.teacher), busyNow = taken();
    if (own && (own.lesson_keys || []).length) {
      const have = new Set(own.lesson_keys.map(k => k.curriculum_id + ':' + k.lecture_number)); setSel((c, l) => have.has(c.id + ':' + l.n));
      if (pl.scope === 'mine') { if (own.reserve_count != null) pl.reserve = own.reserve_count; if (own.mode) pl.mode = own.mode; }
      return;
    }
    if (pl.scope === 'mine') pl.reserve = Math.ceil(leftOf(pl.teacher) * 0.1);
    if (busyNow.size) return setSel((c, l) => !busyNow.has(c.id + ':' + l.n));
    const share = myShare(); setSel(c => share.has(c.id));
  }
  const selOf = id => (pl.scope === 'mine' ? pl.mineSel[id] : pl.sel[id]);
  function lessonCount(c) { return c.lessons.length || (pl.ai[c.id] ? pl.ai[c.id].length : 0); }
  function chosenCount(c) { const s = selOf(c.id); if (!s) return 0; const n = lessonCount(c); return s === 'all' ? n : s.length; }
  function autoOwners() {
    // chapters in book order, handed to each partner in proportion to their classes in this term
    const t = termOf(), ps = pl.ctx.partners;
    if (!t || !ps.length) return;
    // partly shared: every chapter starts as shared, and what was already given to someone stays
    if (pl.scope === 'partial') { pl.ctx.chapters.forEach(c => { if (!pl.owners[c.id]) pl.owners[c.id] = 'both'; }); return; }
    if (pl.scope !== 'split') return;
    if (pl.ctx.chapters.every(c => !pl.sel[c.id] || ps.some(p => p.id === pl.owners[c.id]))) return;
    pl.owners = {};
    const w = ps.map(p => (t.partners.find(x => x.id === p.id) || {}).classes || 1), tot = w.reduce((a, b) => a + b, 0) || 1;
    const chosen = pl.ctx.chapters.filter(c => pl.sel[c.id]), lessons = chosen.reduce((n, c) => n + chosenCount(c), 0) || 1;
    let acc = 0, i = 0;
    for (const c of chosen) {
      while (i < ps.length - 1 && acc >= (w.slice(0, i + 1).reduce((a, b) => a + b, 0) / tot) * lessons - chosenCount(c) / 2) i++;
      pl.owners[c.id] = ps[i].id; acc += chosenCount(c);
    }
  }
  function selection() {
    return pl.ctx.chapters.filter(c => selOf(c.id)).map(c => {
      const s = selOf(c.id), o = { chapter_id: c.id, lectures: s === 'all' ? 'all' : s };
      if (!c.lessons.length && pl.ai[c.id]) o.ai_lessons = pl.ai[c.id];
      return o;
    });
  }
  const payload = () => ({ class_name: pl.ctx.class_name, subject_part: pl.ctx.subject_part, term_id: pl.term, scope: pl.scope, reserve: pl.reserve, mode: pl.mode,
    selection: selection(), owners: divided() ? ownersWithClaims() : undefined, carried_from: pl.carried || undefined, teacher_id: pl.scope === 'mine' ? pl.teacher : undefined });

  const divided = () => pl.scope === 'split' || pl.scope === 'partial';

  function drawPlanner() {
    const c = pl.ctx, t = termOf(), tabs = tab;
    const head = `<div class="ds-bar"><button type="button" class="ds-btn sm" data-back>&larr; My classes</button>
      <b style="font-size:15px;color:#0f172a">${esc(c.class_name)} · ${esc(c.subject_part)}</b>
      ${c.sessions.length > 1 ? `<select aria-label="Session" data-session>${c.sessions.map(s => `<option ${s === c.session ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>` : `<span class="ds-chip mute">Session ${esc(c.session)}</span>`}</div>`;
    let body;
    if (!c.may) body = '<div class="ds-warn">You can read this plan, but only a teacher of this subject, Cord, VP or Admin can change it.</div>';
    if (!c.link) body = `${body || ''}${linkForm()}`;
    else if (!c.terms.length) body = `${body || ''}<div class="ds-warn">There is no term calendar for class ${esc(c.grade)} in session ${esc(c.session)} yet. ${c.manager ? 'Make one in Term calendars.' : 'Ask Cord, VP or Admin to make one.'}</div>${c.manager ? '<button type="button" class="ds-btn pri" data-go-cal>Open Term calendars</button>' : ''}`;
    else if (!pl.ctx.chapters.length) body = `${body || ''}${termBar()}<div data-agree></div>${sylNotice()}`;
    else body = `${body || ''}${termBar()}${sylNotice()}<div data-agree></div><div class="ds-split"><div class="ds-side" data-side></div><div data-main></div></div>`;
    const el = page(head + body);
    on(el, '[data-back]', 'click', () => go('mine'));
    on(el, '[data-session]', 'change', s => openPlanner({ class_name: c.class_name, subject_part: c.subject_part }, s.value));
    on(el, '[data-go-cal]', 'click', () => go('calendars'));
    wireLink(el);
    on(el, '[data-syl]', 'click', () => go('syllabus', { grade: c.grade, subject_part: c.subject_part, session: c.session, calendar_id: termOf().syllabus.calendar_id }));
    if (c.link && c.terms.length) { drawSide(); drawMain(); drawAgree(); const tb = el.querySelector('[data-term]'); if (tb) tb.addEventListener('change', e => { pl.term = Number(e.target.value); initSel(); const x = termOf(); pl.plan = null; drawPlanner(); if (x && x.schedule) loadPlan(x.schedule.id); }); }
  }
  function termBar() {
    const c = pl.ctx, t = termOf(), lost = t.lost || {};
    return `<div class="ds-panel"><div class="ds-f" style="margin:0 0 .6rem"><label>Term<select data-term>${c.terms.map(x => `<option value="${x.id}" ${x.id === pl.term ? 'selected' : ''}>${esc(x.name)} · ${esc(x.calendar)}</option>`).join('')}</select></label>
      <div><div class="ds-sub">${dtl(t.start_date)} to ${dtl(t.end_date)}${t.exam_name ? `<br>${esc(t.exam_name)}${t.exam_start ? `: ${dtl(t.exam_start)}${t.exam_end ? ' to ' + dtl(t.exam_end) : ''}` : ''}` : ''}</div></div></div>
      <div class="ds-stats"><div class="ds-stat"><b>${t.classes}</b><span>classes${t.left != null && t.left !== t.classes ? `, ${t.left} still to come` : ''}</span></div><div class="ds-stat"><b>${lost.holiday || 0}</b><span>lost to holidays</span></div><div class="ds-stat"><b>${lost.exam || 0}</b><span>lost to exams</span></div><div class="ds-stat"><b>${lost.off || 0}</b><span>other days off</span></div></div>
      <div class="ds-note">Holidays come from the academic calendar and are the same for the whole institution. Only classes that fall in the routine for ${esc(c.class_name)} are counted.</div></div>`;
  }

  // where the syllabus of the chosen term stands
  function sylNotice() {
    const t = termOf(), s = t.syllabus, open = '<button type="button" class="ds-btn sm" data-syl>Open syllabus</button>';
    if (!s.approved) return `<div class="ds-warn">${s.status === 'submitted' ? 'The syllabus is waiting for approval. Planning opens once it is approved.' : s.status === 'returned' ? 'The syllabus was returned. Change it and send it again.' : 'There is no approved syllabus yet. Prepare it and send it for approval first.'} ${open}</div>`;
    if (!pl.ctx.chapters.length) return `<div class="ds-warn">The approved syllabus has no lessons in this term. ${open}</div>`;
    return `<div class="ds-note" style="margin:.5rem 0">Lessons and their order come from the approved syllabus.${s.status === 'approved' ? '' : ' A newer version is not approved yet.'} ${open}</div>`;
  }

  // ── lessons partners pick for themselves ──
  const claimsNow = () => termOf().claims || [];
  const claimers = key => claimsNow().filter(c => c.lesson === key && pl.ctx.partners.some(p => p.id === c.teacher_id)).map(c => c.teacher_id);
  const short = id => { const p = pl.ctx.partners.find(x => x.id === id); return p ? p.short || p.name || id : id; };
  const clashList = () => [...new Set(claimsNow().map(c => c.lesson))].filter(k => claimers(k).length > 1);
  function ownersWithClaims() {
    const o = Object.assign({}, pl.owners);
    pl.ctx.chapters.forEach(c => c.lessons.forEach(l => { const who = claimers(c.id + ':' + l.n); if (who.length === 1) o[c.id + ':' + l.n] = who[0]; }));
    return o;
  }
  async function claim(action, body) {
    const r = await call(action, Object.assign({ class_name: pl.ctx.class_name, subject_part: pl.ctx.subject_part, term_id: pl.term }, body));
    const open = [...root.querySelectorAll('[data-ch][open]')].map(d => d.dataset.ch);
    termOf().claims = r.claims; pl.preview = null; drawSide(); drawMain();
    open.forEach(id => { const d = root.querySelector(`[data-ch="${id}"]`); if (d) d.open = true; });
  }
  function clashHtml() {
    const list = clashList(); if (!list.length || !divided()) return '';
    const name = key => { const [c, n] = key.split(':').map(Number), ch = pl.ctx.chapters.find(x => x.id === c), l = ch && ch.lessons.find(x => x.n === n); return l ? ch.chapter + ' · ' + n + '. ' + l.topic : null; };
    return `<div class="ds-err"><b>Picked by two partners.</b> One of you has to take each lesson.${list.map(k => name(k) ? `<div style="margin-top:.5rem">${esc(name(k))}<div style="display:flex;gap:.4rem;flex-wrap:wrap;margin-top:.3rem">${claimers(k).includes(pl.ctx.me) ? claimers(k).map(id => `<button type="button" class="ds-btn sm" data-give="${k}|${esc(id)}">${id === pl.ctx.me ? 'I take it' : esc(short(id)) + ' takes it'}</button>`).join('') : '<span class="ds-note">' + claimers(k).map(id => esc(short(id))).join(' and ') + ' decide this.</span>'}</div></div>` : '').join('')}</div>`;
  }

  // the plan waiting for the partners' OK
  function drawAgree() {
    const box = root.querySelector('[data-agree]'); if (!box) return;
    const t = termOf(), x = t.proposal;
    if (!x) { box.innerHTML = t.declined ? `<div class="ds-warn">The last proposal was declined by ${esc(t.declined.by_name)}.${t.declined.note ? ' "' + esc(t.declined.note) + '"' : ''}</div>` : ''; return; }
    const kind = { shared: 'Whole subject taught together', partial: 'Partly shared, partly divided', split: 'All chapters divided', mine: 'Only ' + (x.summary.chapters[0] ? x.summary.chapters[0].teacher : 'one teacher') + '\'s own classes' }[x.summary.scope] || x.summary.scope;
    const waiting = x.approvals.filter(a => !a.done);
    box.innerHTML = `<div class="ds-panel" style="border-color:#fcd34d;background:#fffdf5"><h3>${x.mine ? 'Your OK is needed' : 'Waiting for agreement'}</h3>
      <div class="ds-sub">Proposed by ${esc(x.by_name)} on ${dt(new Date(x.at).toLocaleDateString('en-CA'))} · ${esc(kind)} · ${plural(x.summary.reserve, 'reserve class', 'reserve classes')}. The routine does not change until every partner accepts.</div>
      <div style="display:flex;gap:.35rem;flex-wrap:wrap;margin:.6rem 0">${x.approvals.map(a => `<span class="ds-chip ${a.done ? 'ok' : 'warn'}">${esc(a.name)}: ${a.done ? 'accepted' + (a.by_name ? ' by ' + esc(a.by_name) : '') : 'waiting'}</span>`).join('')}</div>
      ${x.summary.chapters.map(ch => `<details class="ds-ch"><summary><span class="nm">${esc(ch.chapter)}<br><span class="ds-note">${plural(ch.lessons, 'lesson')}</span></span><span class="ds-chip info">${esc(ch.teacher)}</span></summary><div class="ls">${ch.topics.map(n => `<div class="ds-ls"><span style="width:20px"></span><span>${esc(n)}</span></div>`).join('')}</div></details>`).join('')}
      <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.7rem">
        ${x.mine ? '<button type="button" class="ds-btn pri" data-yes>Accept</button><button type="button" class="ds-btn" data-no>Decline</button>' : ''}
        <button type="button" class="ds-btn sm" data-see>See class by class</button>
        ${x.can_withdraw ? '<button type="button" class="ds-btn sm" data-withdraw>Withdraw</button>' : ''}
        ${x.can_override && waiting.length ? '<button type="button" class="ds-btn sm" data-override>Approve for partner</button>' : ''}
      </div></div>`;
    const reload = async msg => {
      toast(msg, 'success');
      pl.ctx = await call('plan_context', { class_name: pl.ctx.class_name, subject_part: pl.ctx.subject_part, session: pl.ctx.session });
      initSel(); pl.plan = null; drawPlanner(); const n = termOf(); if (n && n.schedule) await loadPlan(n.schedule.id);
    };
    const act = (sel, fn) => on(box, sel, 'click', b => guard(b, fn));
    const answered = r => r.pending ? 'Accepted. Still waiting for ' + r.waiting.join(', ') + '.' : 'Agreed. The plan is now in the routine.';
    act('[data-yes]', async () => reload(answered(await call('proposal_answer', { proposal_id: x.id, accept: true }))));
    act('[data-no]', async () => {
      const note = window.prompt('Why are you declining? (your partner will see this)', ''); if (note === null) return;
      await call('proposal_answer', { proposal_id: x.id, accept: false, note }); await reload('Declined.');
    });
    act('[data-withdraw]', async () => { await call('proposal_withdraw', { proposal_id: x.id }); await reload('Withdrawn.'); });
    act('[data-override]', async () => {
      const note = window.prompt('Approve for ' + waiting.map(a => a.name).join(', ') + '. Write the reason (it is recorded):', ''); if (note === null) return;
      await reload(answered(await call('proposal_override', { proposal_id: x.id, note })));
    });
    act('[data-see]', async () => {
      pl.preview = Object.assign(await call('preview', x.payload), { readonly: true }); drawResult();
      const r = root.querySelector('[data-result]'); if (r && r.scrollIntoView) r.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // book link (inside the planner, when the subject has none)
  function linkForm() {
    const c = pl.ctx;
    return `<div class="ds-panel" data-linkform><h3>Which book is this?</h3><div class="ds-sub">The routine calls it "${esc(c.subject_part)}". Pick the NCTB book it means, once, and every partner will use it.</div>
      <div class="ds-f"><label>Book<select data-books><option value="">Loading…</option></select></label></div>
      <button type="button" class="ds-btn pri" data-linksave disabled>Save the link</button><div data-linkmsg></div></div>`;
  }
  async function wireLink(el) {
    const box = el.querySelector('[data-linkform]'); if (!box) return;
    let books = [];
    try { books = (await call('link_options')).books; } catch (e) { box.querySelector('[data-linkmsg]').innerHTML = `<div class="ds-err">${esc(e.message)}</div>`; return; }
    const sel = box.querySelector('[data-books]'), c = pl.ctx;
    const guess = loose => String(loose).toLowerCase().replace(/[^a-z]/g, '');
    const g = guess(c.subject_part);
    const ranked = books.map((b, i) => ({ b, i, hit: guess(b.book).includes(g) || g.includes(guess(b.book)) ? 1 : 0, cls: b.syllabus_class === c.grade || guess(b.syllabus_class) === guess(c.grade) ? 1 : 0 }));
    sel.innerHTML = `<option value="">Choose a book…</option>` + books.map((b, i) => `<option value="${i}">Class ${esc(b.syllabus_class)} · ${esc(b.book)} · ${esc(String(b.version).replace(' Version', ''))} (${plural(b.chapters, 'chapter')})</option>`).join('');
    const best = ranked.filter(r => r.hit).sort((a, b) => b.cls - a.cls)[0];
    if (best) sel.value = String(best.i);
    const btn = box.querySelector('[data-linksave]'); btn.disabled = !sel.value;
    sel.addEventListener('change', () => { btn.disabled = !sel.value; });
    if (!books.length) box.querySelector('[data-linkmsg]').innerHTML = '<div class="ds-warn">No book is in the Syllabus yet. Import one in Syllabus first.</div>';
    btn.addEventListener('click', () => guard(btn, async () => {
      const b = books[Number(sel.value)];
      await call('link_save', { routine_class: c.grade, subject_part: c.subject_part, syllabus_class: b.syllabus_class, book: b.book, version: b.version, for_version: c.for_version });
      toast('Linked.', 'success'); openPlanner({ class_name: c.class_name, subject_part: c.subject_part }, c.session);
    }));
  }

  // left: the choices
  function drawSide() {
    const side = root.querySelector('[data-side]'); if (!side) return;
    const c = pl.ctx, t = termOf(), mayEdit = c.may;
    const mineOnly = pl.scope === 'mine', many = c.partners.length > 1;
    const scopes = [['shared', 'Teach the whole subject together'], ['partial', 'Partly shared, partly divided'], ['split', 'Divide all chapters']];
    const total = selection().reduce((n, s) => n + (chosenOf(s)), 0);
    side.innerHTML = `<div class="ds-panel"><h3>Plan</h3><div class="ds-sub">${esc(c.link.book)} · ${esc(String(c.link.version).replace(' Version', ''))}</div>
      ${many ? optionsHtml(mayEdit) : ''}
      <div class="ds-f" style="grid-template-columns:1fr">
        ${mineOnly && !c.partners.some(p => p.id === c.me) ? `<label>Whose classes<select data-teacher ${mayEdit ? '' : 'disabled'}>${c.partners.map(p => `<option value="${esc(p.id)}" ${p.id === pl.teacher ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        ${many && !mineOnly ? `<label>How the chapters are shared which lessons<select data-scope ${mayEdit ? '' : 'disabled'}>${scopes.map(([k, n]) => `<option value="${k}" ${pl.scope === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
        <label>Reserve classes (kept free for revision and delays)<input type="number" min="0" max="${mineOnly ? leftOf(pl.teacher) : t.left == null ? t.classes : t.left}" inputmode="numeric" value="${pl.reserve}" data-reserve ${mayEdit ? '' : 'disabled'}></label>
        <label>Spread<select data-mode ${mayEdit ? '' : 'disabled'}><option value="even" ${pl.mode === 'even' ? 'selected' : ''}>Evenly through the term</option><option value="front" ${pl.mode === 'front' ? 'selected' : ''}>Early, spare classes at the end</option></select></label>
        ${c.carry.length && c.partners.length > 1 ? `<label>Copy the division of an earlier year<select data-carry ${mayEdit ? '' : 'disabled'}><option value="">Start fresh</option>${c.carry.map(x => `<option value="${x.id}" ${pl.carried === x.id ? 'selected' : ''}>${esc(x.session)} · ${esc(x.class_name)} · ${esc(x.term)}</option>`).join('')}</select></label>` : ''}
      </div>
      <div class="ds-note" data-count>${plural(total, 'lesson')} for ${plural(mineOnly ? leftOf(pl.teacher) : t.left == null ? t.classes : t.left, 'class', 'classes')}.</div>
      ${divided() ? partnerBar() : ''}
      ${mayEdit ? '<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.8rem"><button type="button" class="ds-btn pri" data-preview style="flex:1">Distribute</button></div>' : ''}
    </div>`;
    const bind = (sel, ev, fn) => side.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(n, e)));
    bind('[data-scope]', 'change', n => { pl.scope = n.value; pl.preview = null; pl.owners = {}; autoOwners(); drawSide(); drawMain(); });
    bind('[data-count-of]', 'click', n => {
      const mine = n.dataset.countOf === 'mine'; if (mine === (pl.scope === 'mine')) return;
      const s = t.schedule; pl.scope = mine ? 'mine' : s && s.scope !== 'mine' ? s.scope : 'shared'; pl.preview = null; pl.error = '';
      if (mine) mineStart(); else { pl.reserve = s && s.scope !== 'mine' ? s.reserve_count : Math.ceil((t.left == null ? t.classes : t.left) * 0.1); autoOwners(); }
      drawSide(); drawMain();
    });
    bind('[data-teacher]', 'change', n => { pl.teacher = n.value; pl.preview = null; mineStart(); drawSide(); drawMain(); });
    bind('[data-reserve]', 'input', n => { pl.reserve = Math.max(0, Math.floor(Number(n.value) || 0)); pl.preview = null; });
    bind('[data-reserve]', 'change', () => { drawSide(); });
    bind('[data-mode]', 'change', n => { pl.mode = n.value; pl.preview = null; });
    bind('[data-carry]', 'change', n => carryFrom(Number(n.value) || null));
    bind('[data-preview]', 'click', n => guard(n, runPreview));
  }
  // The two ways to count, side by side, with what each would mean for the lessons of this term.
  const room = (lessons, classes, reserve) => {
    if (!classes) return 'No classes left in this term.';
    if (!lessons) return 'No lesson ticked yet.';
    if (lessons > classes) return `${plural(lessons, 'lesson')}: ${lessons - classes >= classes ? 'some classes take three or more' : plural(lessons - classes, 'class', 'classes') + ' take two'}.`;
    const spare = classes - lessons; return spare >= reserve ? `${plural(lessons, 'lesson')}, ${spare} ${spare === 1 ? 'class' : 'classes'} free.` : `${plural(lessons, 'lesson')}, only ${spare} free of the ${reserve} you want to keep.`;
  };
  function optionsHtml(mayEdit) {
    const c = pl.ctx, t = termOf(), me = c.partners.some(p => p.id === c.me), total = t.left == null ? t.classes : t.left, mineN = leftOf(pl.teacher);
    const all = c.chapters.reduce((n, x) => n + x.lessons.length, 0), ticked = Object.values(pl.mineSel).reduce((n, l) => n + l.length, 0), on = pl.scope === 'mine';
    const s = t.schedule, own = s && s.scope === 'mine' ? [...new Set((s.tracks || []).filter(x => x.teacher_id && x.teacher_id !== pl.teacher).map(x => x.teacher_id))].filter(id => c.partners.some(p => p.id === id)) : [];
    const names = own.map(id => short(id)).join(', '), agreed = s && s.scope !== 'mine' && (s.tracks || []).length;
    const tip = own.length ? `${names} already planned only their own classes, so planning only ${me ? 'yours' : 'this teacher\'s'} fits best.`
      : agreed ? 'You already have an agreed plan for all classes. Keeping to it is the simplest.'
      : all > mineN ? `The whole term has ${plural(all, 'lesson')}, more than ${me ? 'your own classes' : 'these classes'} can hold, so sharing the chapters over all classes fits best.`
      : 'Both ways fit. Share the chapters if you teach one book together; keep to your own classes if each of you teaches a separate part.';
    const row = (k, n, title, text) => `<button type="button" role="radio" class="ds-opt" data-count-of="${k}" aria-checked="${(k === 'mine') === on}" ${mayEdit ? '' : 'disabled'}><span class="n">${n}</span><b>${title}</b><small>${text}</small></button>`;
    return `<div class="ds-opts" role="radiogroup" aria-label="Which classes to count">
      ${row('mine', mineN, me ? 'Only my classes' : 'Only one teacher\'s classes', `${room(ticked, mineN, on ? pl.reserve : 0)} Partners' classes are not touched.`)}
      ${row('all', total, 'All classes, with partners', `${room(all, total, on ? 0 : pl.reserve)} The chapters are shared.`)}</div>
      <div class="ds-note">${c.partners.map(p => `${esc(p.short || p.name)}${p.id === c.me ? ' (you)' : ''} ${leftOf(p.id)}`).join(' · ')}${t.together ? ` · ${plural(t.together, 'class', 'classes')} taken by two teachers together` : ''}</div>
      <div class="ds-good" style="margin:.6rem 0 0">${esc(tip)}</div>
      ${!on && own.length ? `<div class="ds-warn">${esc(names)} ${own.length === 1 ? 'has a plan' : 'have plans'} for their own classes. A plan for all classes replaces it once they accept.</div>` : ''}
      ${on && agreed ? '<div class="ds-warn">This ends the plan you agreed together. After your partner accepts, each of you plans your own classes.</div>' : ''}`;
  }
  const chosenOf = s => { const c = pl.ctx.chapters.find(x => x.id === s.chapter_id); if (!c) return 0; const n = lessonCount(c); return s.lectures === 'all' ? n : s.lectures.length; };
  function partnerBar() {
    const t = termOf(), per = new Map();
    let shared = 0;
    pl.ctx.chapters.forEach(c => { if (pl.sel[c.id] && pl.owners[c.id] === 'both') shared += chosenCount(c); else if (pl.sel[c.id] && pl.owners[c.id]) per.set(pl.owners[c.id], (per.get(pl.owners[c.id]) || 0) + chosenCount(c)); });
    return `<div class="ds-h" style="margin-top:.9rem">Lessons per partner</div>${pl.ctx.partners.map(p => `<div class="ds-note" style="display:flex;justify-content:space-between;gap:.5rem"><span>${esc(p.name || p.short || p.id)}${p.id === pl.ctx.me ? ' (you)' : ''}</span><span>${plural(per.get(p.id) || 0, 'lesson')}${pl.scope === 'partial' ? ' of their own' : ''} · ${plural((t.partners.find(x => x.id === p.id) || {}).classes || 0, 'class', 'classes')}</span></div>`).join('')}
      ${pl.scope === 'partial' ? `<div class="ds-note" style="margin-top:.35rem">Shared: ${plural(shared, 'lesson')}, taken by the partners in turn.</div>` : ''}
      <button type="button" class="ds-btn sm" data-reown style="margin-top:.5rem">${pl.scope === 'partial' ? 'Share every chapter' : 'Divide evenly again'}</button>`;
  }

  async function carryFrom(id) {
    pl.carried = id; pl.preview = null;
    if (!id) { initSel(); drawSide(); drawMain(); return; }
    try {
      const r = await call('carry_source', { schedule_id: id });
      pl.scope = r.scope || 'shared'; pl.mode = r.mode || 'even'; if (r.reserve != null) pl.reserve = r.reserve;
      pl.owners = r.owners || {}; if (pl.scope === 'mine' && pl.ctx.partners.length < 2) pl.scope = 'shared';
      if (pl.scope === 'mine') setSel(ch => pl.owners[ch.id] === pl.teacher || pl.owners[ch.id] === 'both');
      autoOwners();
      toast('Copied the settings of that plan. Check them, then press Distribute.', 'success');
    } catch (e) { toast(e.message, 'error'); pl.carried = null; }
    drawSide(); drawMain();
  }

  // right: chapters, then the result
  function drawMain() {
    const main = root.querySelector('[data-main]'); if (!main) return;
    const c = pl.ctx, mayEdit = c.may;
    main.innerHTML = `${pl.error ? `<div class="ds-err">${esc(pl.error)}</div>` : ''}
      <div data-result></div>
      <div data-same></div>
      ${clashHtml()}
      ${pl.scope === 'mine' ? mineBar(mayEdit) : ''}
      <div class="ds-h" style="margin-top:0">Chapters and lessons of this term</div>
      ${divided() ? '<div class="ds-note" style="margin-bottom:.5rem">Choose a partner for each chapter, or open it and tick the lessons you will take yourself.</div>' : ''}
      ${c.chapters.map(ch => chapterHtml(ch, mayEdit)).join('')}`;
    const m = main;
    drawSame(m.querySelector('[data-same]'));
    const redraw = () => { const open = [...m.querySelectorAll('[data-ch][open]')].map(d => d.dataset.ch); pl.preview = null; drawSide(); drawMain(); open.forEach(id => { const d = root.querySelector(`[data-ch="${id}"]`); if (d) d.open = true; }); };
    m.querySelectorAll('[data-pickch]').forEach(i => { i.addEventListener('click', e => e.stopPropagation()); i.indeterminate = i.dataset.some === '1'; i.addEventListener('change', () => { const ch = c.chapters.find(x => x.id === Number(i.dataset.pickch)); if (i.checked) pl.mineSel[ch.id] = ch.lessons.map(l => l.n); else delete pl.mineSel[ch.id]; redraw(); }); });
    m.querySelectorAll('[data-pickl]').forEach(i => i.addEventListener('change', () => { const [id, n] = i.dataset.pickl.split(':').map(Number), set = new Set(pl.mineSel[id] || []); if (i.checked) set.add(n); else set.delete(n); if (set.size) pl.mineSel[id] = [...set].sort((a, b) => a - b); else delete pl.mineSel[id]; redraw(); }));
    m.querySelectorAll('[data-tick]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.tick, busyNow = taken(), share = myShare(); setSel((ch, l) => (k === 'none' ? false : k === 'share' ? share.has(ch.id) && !busyNow.has(ch.id + ':' + l.n) : !busyNow.has(ch.id + ':' + l.n))); redraw(); }));
    m.querySelectorAll('[data-mine]').forEach(i => i.addEventListener('change', () => guard(i, () => claim('claim_set', { lessons: [i.dataset.mine], mine: i.checked }))));
    m.querySelectorAll('[data-give]').forEach(b => b.addEventListener('click', () => guard(b, () => { const [k, id] = b.dataset.give.split('|'); return claim('claim_resolve', { lessons: [k], teacher_id: id }); })));
    m.querySelectorAll('[data-owner]').forEach(s => { s.addEventListener('click', e => e.stopPropagation()); s.addEventListener('change', () => { pl.owners[Number(s.dataset.owner)] = s.value; pl.preview = null; drawSide(); }); });
    const re = root.querySelector('[data-reown]'); if (re) re.addEventListener('click', () => { pl.owners = {}; autoOwners(); pl.preview = null; drawSide(); drawMain(); });
    drawResult();
  }
  function mineBar(mayEdit) {
    const busyNow = taken(), me = pl.teacher === pl.ctx.me; let free = 0, both = 0;
    pl.ctx.chapters.forEach(c => c.lessons.forEach(l => { const k = c.id + ':' + l.n, on = (pl.mineSel[c.id] || []).includes(l.n); if (!on && !busyNow.has(k)) free++; if (on && busyNow.has(k)) both++; }));
    return `<div class="ds-panel" style="padding:.75rem"><div class="ds-sub">Tick what ${me ? 'you teach' : esc(short(pl.teacher)) + ' teaches'} in ${me ? 'your' : 'their'} own classes.${free ? ` <b>${plural(free, 'lesson')}</b> ${free === 1 ? 'is' : 'are'} in nobody's plan yet.` : ' Every lesson of the term is in somebody\'s plan.'}${both ? ` <b>${plural(both, 'lesson')}</b> ${both === 1 ? 'is' : 'are'} also planned by a partner.` : ''}</div>
      ${mayEdit ? '<div style="display:flex;gap:.4rem;flex-wrap:wrap;margin-top:.5rem"><button type="button" class="ds-btn sm" data-tick="share">A fair share</button><button type="button" class="ds-btn sm" data-tick="left">Everything nobody has</button><button type="button" class="ds-btn sm" data-tick="none">Clear</button></div>' : ''}</div>`;
  }
  function mineChapter(ch, mayEdit) {
    const sel = pl.mineSel[ch.id] || [], n = ch.lessons.length, busyNow = taken(), by = [...new Set(ch.lessons.flatMap(l => busyNow.get(ch.id + ':' + l.n) || []))], dis = mayEdit ? '' : 'disabled';
    return `<details class="ds-ch" data-ch="${ch.id}"><summary>
      <input type="checkbox" data-pickch="${ch.id}" data-some="${sel.length && sel.length < n ? 1 : 0}" ${sel.length === n ? 'checked' : ''} ${dis} aria-label="Teach ${esc(ch.chapter)}">
      <span class="nm">${esc(ch.chapter)}<br><span class="ds-note">${sel.length ? `${sel.length} of ${plural(n, 'lesson')}` : plural(n, 'lesson')}</span></span>${by.map(id => `<span class="ds-chip ${sel.length ? 'warn' : 'info'}">${esc(short(id))} has it</span>`).join('')}
    </summary><div class="ls">${ch.lessons.map(l => { const who = busyNow.get(ch.id + ':' + l.n) || []; return `<label class="ds-ls"><input type="checkbox" data-pickl="${ch.id}:${l.n}" ${sel.includes(l.n) ? 'checked' : ''} ${dis}><span>${l.n}. ${esc(l.topic)}${who.map(id => ` <span class="ds-chip info">${esc(short(id))}</span>`).join('')}</span></label>`; }).join('')}</div></details>`;
  }

  // ── one chapter under two names ──
  const sameArgs = () => ({ grade: pl.ctx.grade, subject_part: pl.ctx.subject_part, version: pl.ctx.for_version });
  async function checkSame() {
    const at = pl; if (!at.ctx.may || !at.ctx.link || !at.ctx.chapters.length) return;
    try { at.same = await call('chapters_check', sameArgs()); } catch (e) { return; }
    if (pl === at) { const box = root.querySelector('[data-main] [data-same]'); if (box) drawSame(box); }
  }
  function drawSame(box) {
    if (!box || !pl.same) return;
    const here = new Set(pl.ctx.chapters.map(c => c.chapter));
    sameHtml(box, { ...pl.same, joined: [], pairs: pl.same.pairs.filter(p => here.has(p.a) && here.has(p.b)) }, sameArgs(), () => openPlanner({ class_name: pl.ctx.class_name, subject_part: pl.ctx.subject_part }, pl.ctx.session));
  }
  function sameHtml(box, r, args, done) {
    if (!r.pairs.length && !r.joined.length) { box.innerHTML = ''; return; }
    box.innerHTML = `${r.pairs.length ? `<div class="ds-warn"><b>Is this one chapter under two names?</b>${r.pairs.map((p, i) => `<div style="margin-top:.55rem;color:#0f172a">${esc(p.a)}<br>${esc(p.b)} <span class="ds-chip ${p.by === 'gemini' ? 'info' : 'mute'}">${p.by === 'gemini' ? 'Gemini says the same' : 'Names look alike'}</span>
        <div style="display:flex;gap:.4rem;flex-wrap:wrap;margin-top:.35rem"><button type="button" class="ds-btn sm pri" data-same-yes="${i}">Yes, one chapter</button><button type="button" class="ds-btn sm" data-same-no="${i}">No, two chapters</button></div></div>`).join('')}</div>` : ''}
      ${r.joined.length ? `<details class="ds-ch"><summary><span class="nm">${plural(r.joined.length, 'pair')} of names joined</span></summary><div class="ls">${r.joined.map((p, i) => `<div class="ds-ls" style="flex-wrap:wrap"><span style="flex:1;min-width:200px">${esc(p.a)}<br>${esc(p.b)}</span><button type="button" class="ds-btn sm" data-same-undo="${i}">Separate again</button></div>`).join('')}</div></details>` : ''}`;
    const send = (sel, list, same) => on(box, sel, 'click', b => guard(b, async () => { const p = list[Number(Object.values(b.dataset)[0])]; await call('chapters_same_set', Object.assign({}, args, { a: p.a, b: p.b, same })); toast(same ? 'Joined into one chapter.' : 'Kept as two chapters.', 'success'); await done(); }));
    send('[data-same-yes]', r.pairs, true); send('[data-same-no]', r.pairs, false); send('[data-same-undo]', r.joined, false);
  }
  function chapterHtml(ch, mayEdit) {
    if (pl.scope === 'mine') return mineChapter(ch, mayEdit);
    const partner = pl.ctx.partners.some(p => p.id === pl.ctx.me);
    const n = ch.lessons.length;
    return `<details class="ds-ch" data-ch="${ch.id}"><summary>
      <span class="nm">${esc(ch.chapter)}<br><span class="ds-note">${plural(n, 'lesson')}</span></span>
      ${divided() && pl.ctx.partners.length ? `<select data-owner="${ch.id}" aria-label="Partner for ${esc(ch.chapter)}">${pl.scope === 'partial' ? `<option value="both" ${pl.owners[ch.id] === 'both' ? 'selected' : ''}>Shared</option>` : ''}${pl.ctx.partners.map(p => `<option value="${esc(p.id)}" ${String(pl.owners[ch.id]) === String(p.id) ? 'selected' : ''}>${esc(p.short || p.name || p.id)}</option>`).join('')}</select>` : ''}
    </summary><div class="ls">
      ${ch.lessons.map(l => { const key = ch.id + ':' + l.n, who = claimers(key); return `<label class="ds-ls">${divided() && partner ? `<input type="checkbox" data-mine="${key}" ${who.includes(pl.ctx.me) ? 'checked' : ''} aria-label="I take lesson ${l.n}">` : '<span style="width:20px"></span>'}<span>${l.n}. ${esc(l.topic)}${divided() ? who.map(id => ` <span class="ds-chip ${who.length > 1 ? 'bad' : 'info'}">${esc(short(id))}</span>`).join('') : ''}</span></label>`; }).join('')}
    </div></details>`;
  }

  async function runPreview() {
    pl.error = '';
    if (divided() && clashList().length) { pl.error = 'Some lessons are picked by two partners. Decide them first.'; drawMain(); return; }
    try { pl.preview = await call('preview', payload()); } catch (e) { pl.error = e.message; pl.preview = null; }
    drawMain();
    const r = root.querySelector('[data-result]'); if (r && r.scrollIntoView) r.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function drawResult() {
    const box = root.querySelector('[data-result]'); if (!box) return;
    const p = pl.preview, a = pl.plan;
    if (p) {
      const need = p.needs || [];
      box.innerHTML = `<div class="ds-panel"><h3>Result of distributing</h3>${p.kept ? `<div class="ds-note">${plural(p.kept, 'lesson')} already taught stay as they are and are not planned again.</div>` : ''}
        ${(p.overlap || []).length ? `<div class="ds-warn">Planned twice: ${p.overlap.map(o => `${esc(o.chapter)} (${plural(o.lessons, 'lesson')}) is also in ${esc(o.teacher)}'s plan`).join('; ')}. Untick it, or keep it if you both want to teach it.</div>` : ''}
        ${p.tracks.map(t => `<div style="margin-top:.7rem"><b style="font-size:13px;color:#0f172a">${t.teacher ? esc(t.teacher) : 'Everyone teaching this subject'}</b>${t.existing ? ' <span class="ds-chip mute">Saved plan, not changed</span>' : ''}
          <div class="ds-stats"><div class="ds-stat"><b>${t.classes}</b><span>classes</span></div><div class="ds-stat"><b>${t.lessons}</b><span>lessons</span></div><div class="ds-stat"><b>${t.reserve}</b><span>reserve</span></div><div class="ds-stat"><b>${t.spare}</b><span>spare</span></div></div>
          ${t.short ? `<div class="ds-warn">Short by ${plural(t.short, 'class', 'classes')}: some classes take two lessons. Add classes, lower the reserve or tick fewer lessons.</div>` : ''}
          ${t.beyond ? `<div class="ds-err">${plural(t.beyond, 'lesson')} would fall after the term ends.</div>` : ''}
          </div>`).join('')}
        ${boardHtml(p.tracks, p.board || [], null)}
        ${pl.ctx.may && !p.readonly ? `<div class="ds-foot"><span class="n">${need.length ? 'Looks right? Send it to ' + esc(need.map(short).join(', ')) + '. It goes into the routine once ' + (need.length > 1 ? 'every partner accepts' : 'they accept') + '.' : p.scope === 'mine' ? 'Looks right? It goes into these classes at once. Partners\' classes stay as they are.' : 'Looks right? Save it to put the lessons in the routine.'}</span><button type="button" class="ds-btn pri" data-save>${need.length ? 'Send for agreement' : 'Save this plan'}</button></div>` : ''}</div>`;
      const sv = box.querySelector('[data-save]'); if (sv) sv.addEventListener('click', () => guard(sv, async () => {
        pl.view = 'all';
        const r = await call('save', payload()); toast(r.pending ? 'Sent to ' + r.waiting.join(', ') + '. It starts when they accept.' : 'Plan saved.', 'success');
        const ctx = await call('plan_context', { class_name: pl.ctx.class_name, subject_part: pl.ctx.subject_part, session: pl.ctx.session });
        pl.ctx = ctx; pl.plan = null; initSel(); drawPlanner(); const n = termOf(), id = r.schedule_id || (n && n.schedule && n.schedule.id); if (id) await loadPlan(id);
      }));
      boardWire(box, () => drawResult());
      return;
    }
    if (a) { drawSaved(box); return; }
    box.innerHTML = '';
  }

  // ── every class of the section in one list, whoever teaches it ──
  // edit: null (read only) or { can }. A class nobody has planned yet is shown as such.
  function boardHtml(tracks, board, edit) {
    const many = pl.ctx.partners.length > 1, today = pl.ctx.today;
    const at = new Map(), whoAt = new Map(board.map(b => [b.date + '|' + b.period, b.who]));
    tracks.forEach(t => t.cells.forEach((c, i) => { const k = c.date + '|' + c.period; (at.get(k) || at.set(k, []).get(k)).push({ c, i, t }); }));
    const from = edit ? tracks.reduce((d, t) => { const x = t.cells[Math.max(0, t.floor - 6)]; return x && x.date < d ? x.date : d; }, today) : '';
    const items = [], seen = new Set();
    const put = b => { const k = b.date + '|' + b.period; if (seen.has(k) || b.date < from) return; seen.add(k);
      const list = at.get(k) || [];
      list.forEach(x => items.push({ c: x.c, past: edit ? x.i < x.t.floor : false, can: !!(edit && edit.can && x.i >= x.t.floor), track: x.t.id, who: x.t.teacher_id ? [x.t.teacher_id] : whoAt.get(k) || [] }));
      if (!list.length && b.date >= today) items.push({ c: { date: b.date, period: b.period, state: 'open', lessons: [] }, who: b.who || [] }); };
    (board.length ? board : tracks.flatMap(t => t.cells)).forEach(put);
    const shown = pl.view === 'all' ? items : items.filter(x => x.who.includes(pl.view));
    const tab = (k, v, n) => `<button type="button" class="${pl[k] === v ? 'on' : ''}" data-set="${k}|${esc(v)}">${esc(n)}</button>`;
    return `<div class="ds-bar" style="margin:1rem 0 .4rem"><div class="ds-seg">${tab('by', 'class', 'Class by class')}${tab('by', 'chapter', 'By chapter')}</div>
      ${many ? `<div class="ds-seg">${tab('view', 'all', 'Everyone')}${pl.ctx.partners.map(p => tab('view', p.id, p.id === pl.ctx.me ? 'Me' : p.short || p.name)).join('')}</div>` : ''}</div>
      ${pl.by === 'chapter' ? byChapter(shown) : shown.length ? cellsHtml(shown, many) : '<p class="ds-note">No classes to show.</p>'}`;
  }
  function boardWire(box, redraw) { box.querySelectorAll('[data-set]').forEach(b => b.addEventListener('click', () => { const [k, v] = b.dataset.set.split('|'); pl[k] = v; redraw(); })); }
  // who teaches each chapter, in how many classes and between which dates
  function byChapter(items) {
    const rows = new Map(); pl.ctx.chapters.forEach(c => rows.set(c.chapter, new Map()));
    items.forEach(x => x.c.lessons.forEach(l => { const ch = l.chapter || 'Other lessons', m = rows.get(ch) || rows.set(ch, new Map()).get(ch), k = x.who.map(short).join(', ') || 'Nobody', e = m.get(k) || { n: 0, keys: new Set(), a: x.c.date, b: x.c.date }; e.n++; e.keys.add(l.key); if (x.c.date > e.b) e.b = x.c.date; if (x.c.date < e.a) e.a = x.c.date; m.set(k, e); }));
    const list = [...rows].map(([ch, m]) => ({ ch, parts: [...m].map(([who, e]) => ({ who, n: e.keys.size, when: e.a === e.b ? dt(e.a) : `${dt(e.a)} to ${dt(e.b)}` })) }));
    const none = pl.view === 'all' ? 'Nobody yet' : 'Not theirs';
    return `<div class="ds-pr-desk"><table class="ds-table"><thead><tr><th>Chapter</th><th>Teacher</th><th>Lessons</th><th>When</th></tr></thead><tbody>${list.map(r => (r.parts.length ? r.parts : [null]).map((p, i) => `<tr><td>${i ? '' : esc(r.ch)}</td>${p ? `<td>${esc(p.who)}</td><td>${p.n}</td><td>${p.when}</td>` : `<td colspan="3"><span class="ds-chip ${pl.view === 'all' ? 'warn' : 'mute'}">${none}</span></td>`}</tr>`).join('')).join('')}</tbody></table></div>
      <div class="ds-pr-phone">${list.map(r => `<div class="ds-pr-card"><b>${esc(r.ch)}</b>${r.parts.map(p => `<div class="m"><span class="ds-who">${esc(p.who)}</span> · ${plural(p.n, 'lesson')}<br>${p.when}</div>`).join('') || `<div class="m"><span class="ds-chip ${pl.view === 'all' ? 'warn' : 'mute'}">${none}</span></div>`}</div>`).join('')}</div>`;
  }

  // the classes as cards. Past ones are greyed, editable ones get the buttons.
  function cellsHtml(items, many) {
    let last = '';
    return items.map(({ c, past, can, track, who }) => {
      const open = c.state === 'open', [label, tone] = open ? ['No plan yet', 'warn'] : STATE[c.state] || ['', 'mute'], today = pl.ctx.today;
      const head = c.date !== last ? `<div class="ds-day">${dt(c.date)}</div>` : ''; last = c.date;
      const text = c.lessons.length ? c.lessons.map(l => `${esc(l.topic || l.key && l.key.lecture_number || 'Lesson')}${portionText(l)}${l.chapter ? `<i>${esc(l.chapter)}</i>` : ''}`).join('<hr style="border:0;border-top:1px dashed #e2e8f0;margin:.3rem 0">') : `<span class="ds-note">${open ? 'Nobody has planned this class' : c.state === 'held' ? 'Held, lesson moved to the next class' : c.state === 'reserve' ? 'Reserve class' : 'Spare class'}</span>`;
      const id = `${track}|${c.date}|${esc(c.period)}`;
      return `${head}<div data-day="${c.date}" class="ds-cell ${past ? 'past' : ''} ${open ? 'open-slot' : ''} ${c.date === today ? 'today' : ''}"><div class="when">${esc(period(c.period))}<small>${dt(c.date)}</small>${many && who.length ? `<span class="ds-who">${esc(who.map(x => (x === pl.ctx.me ? 'Me' : short(x))).join(', '))}</span>` : ''}</div><div class="what">${text}</div>
        <div class="act st"><span class="ds-chip ${tone}">${label}</span>${can ? '<button type="button" class="ds-btn sm ds-more" data-more aria-expanded="false">Change</button>' : ''}</div>
        ${can ? `<div class="act bt">${c.lessons.length ? `<button type="button" class="ds-btn sm warn" data-hold="${id}">Hold</button>` : ''}<button type="button" class="ds-btn sm" data-next="${id}">Add next lesson</button><button type="button" class="ds-btn sm" data-nextpart="${id}">Add next lesson partly</button>${c.lessons.length ? `<button type="button" class="ds-btn sm" data-move="${id}">Move</button>` : ''}<button type="button" class="ds-btn sm" data-redo="${id}">Re-distribute from here</button></div>` : ''}</div>`;
    }).join('');
  }

  async function loadPlan(id) {
    try { pl.plan = await call('get_plan', { schedule_id: id }); } catch (e) { pl.error = e.message; }
    drawResult();
  }
  function drawSaved(box) {
    const a = pl.plan, s = a.schedule, canEdit = a.can;
    box.innerHTML = `<div class="ds-panel"><h3>${esc(s.class_name)} · ${esc(s.subject_part)} · ${esc(s.term)}</h3>
      <div class="ds-sub">${plural(a.tracks.length, 'track')} · reserve ${s.reserve} · today is ${dtl(a.today)}</div>
      <button type="button" class="ds-btn sm" data-today style="margin-top:.5rem">Go to today's class</button>${canEdit && pl.ctx.partners.some(p => p.id === pl.ctx.me) && a.tracks.every(t => t.teacher_id && t.teacher_id !== pl.ctx.me) ? ' <button type="button" class="ds-btn sm pri" data-toplan style="margin-top:.5rem">Plan my classes</button>' : ''}
      ${a.tracks.map(t => {
        const ld = t.load || {}, who = t.teacher_id ? ((pl.ctx.partners.find(p => String(p.id) === String(t.teacher_id)) || {}).name || 'Partner') : 'Everyone teaching this subject';
        return `<div style="margin-top:.9rem"><b style="font-size:13px;color:#0f172a">${esc(who)}</b>
          ${ld.level === 'over' ? `<div class="ds-err">${ld.beyond ? plural(ld.beyond, 'lesson') + ' will fall after the term ends.' : plural(ld.needDouble, 'class', 'classes') + ' will need two lessons.'} Add classes or reduce the portion.</div>` : ld.level === 'low' ? `<div class="ds-warn">Only ${ld.spare} spare ${ld.spare === 1 ? 'class' : 'classes'} left for ${plural(ld.lessons, 'lesson')} still to teach${ld.heavy ? '; many coming weeks have two lessons in one class' : ''}.</div>` : `<div class="ds-good">On track: ${plural(ld.lessons || 0, 'lesson')} left for ${plural(ld.classes || 0, 'class', 'classes')}, ${ld.spare || 0} spare.</div>`}
          </div>`;
      }).join('')}
      ${canEdit ? '<div class="ds-note" style="margin-top:.6rem">You can hold or move today\'s class, coming classes and the last 2 classes before today.</div>' : ''}
      ${boardHtml(a.tracks, a.board || [], { can: canEdit })}
      <div class="ds-foot"><span class="n">${s.hidden ? 'Hidden from students.' : 'Students see the lesson in their routine.'}</span>
        <button type="button" class="ds-btn sm" data-history>Past classes</button>
        ${canEdit ? `<button type="button" class="ds-btn sm" data-hide>${s.hidden ? 'Show to students' : 'Hide from students'}</button>` : ''}</div></div>`;
    bindActions(box);
    boardWire(box, () => drawSaved(box));
    box.querySelectorAll('[data-more]').forEach(b => b.addEventListener('click', () => { const open = b.closest('.ds-cell').classList.toggle('open'); b.setAttribute('aria-expanded', open); b.textContent = open ? 'Close' : 'Change'; }));
    box.querySelector('[data-today]').addEventListener('click', () => {
      const next = [...box.querySelectorAll('[data-day]')].find(n => n.dataset.day >= a.today);
      if (next) next.scrollIntoView({ behavior: 'smooth', block: 'center' }); else toast('There are no more classes in this term.');
    });
    const tp = box.querySelector('[data-toplan]'); if (tp) tp.addEventListener('click', () => root.querySelector('[data-side]').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    const hi = box.querySelector('[data-history]'); if (hi) hi.addEventListener('click', () => guard(hi, () => showHistory(pl.ctx.class_name, pl.ctx.subject_part)));
    const hb = box.querySelector('[data-hide]'); if (hb) hb.addEventListener('click', () => guard(hb, async () => { await call('set_hidden', { schedule_id: s.id, hidden: !s.hidden }); await loadPlan(s.id); }));
  }
  function bindActions(box) {
    const s = pl.plan.schedule, send = (action, v, extra) => guard(null, async () => {
      const [track, date, per] = v.split('|');
      const r = await call(action, { schedule_id: s.id, track_id: Number(track), date, period: per, ...(extra || {}) });
      toast(action === 'hold' ? 'Held. The lesson moves to the next class.' : action === 'add_next' ? 'Next lesson added to this class.' : action === 'add_next_part' ? 'Started the next lesson here. The rest stays in its own class.' : action === 'move' ? 'Moved.' : 'Re-distributed.', 'success');
      if (r.load && r.load.level === 'over') toast('The lessons no longer fit in this term.', 'error');
      await loadPlan(s.id);
    });
    box.querySelectorAll('[data-hold]').forEach(b => b.addEventListener('click', () => send('hold', b.dataset.hold)));
    box.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', () => send('add_next', b.dataset.next)));
    box.querySelectorAll('[data-nextpart]').forEach(b => b.addEventListener('click', () => send('add_next_part', b.dataset.nextpart)));
    box.querySelectorAll('[data-redo]').forEach(b => b.addEventListener('click', () => { if (window.confirm('Spread the remaining lessons again from this class? Lessons you pinned by moving them stay where they are.')) send('redistribute', b.dataset.redo); }));
    box.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () => {
      const [track, date, per] = b.dataset.move.split('|'), t = pl.plan.tracks.find(x => x.id === Number(track));
      const idx = t.cells.findIndex(c => c.date === date && c.period === per), later = t.cells.slice(idx + 1);
      sheet(`<h3 style="margin:0 0 .3rem;font-size:16px;color:#0f172a">Move this lesson</h3><div class="ds-sub">From ${dt(date)}, ${esc(period(per))}. Pick the class it should go to.</div>
        <div style="display:flex;flex-direction:column;gap:.4rem;margin-top:.8rem">${later.map(c => `<button type="button" class="ds-btn" style="justify-content:space-between" data-to="${c.date}|${esc(c.period)}"><span>${dt(c.date)} · ${esc(period(c.period))}</span><span class="ds-chip ${(STATE[c.state] || [0, 'mute'])[1]}">${(STATE[c.state] || ['', ''])[0]}</span></button>`).join('')}</div>
        <button type="button" class="ds-btn" style="margin-top:.8rem;width:100%" data-close>Cancel</button>`, el => {
        el.querySelectorAll('[data-to]').forEach(x => x.addEventListener('click', () => { const [d, p] = x.dataset.to.split('|'); close(); send('move', b.dataset.move, { to: { date: d, period: p } }); }));
      });
    }));
  }
  // what was already taught, kept per section and subject for review
  async function showHistory(className, part) {
    const h = await call('history', { class_name: className, subject_part: part });
    sheet(`<h3 style="margin:0 0 .2rem;font-size:16px;color:#0f172a">${esc(className)} · ${esc(part)}: past classes</h3><div class="ds-sub">Kept for review. The record stays even after the term is over.</div>
      ${h.terms.length ? h.terms.map(t => `<div class="ds-h">${esc(t.session)} · ${esc(t.term)} <span class="ds-chip ok">${plural(t.taught, 'class', 'classes')} taught</span>${t.held ? ` <span class="ds-chip warn">${t.held} held</span>` : ''}</div>
        ${t.rows.length ? t.rows.map(r => `<div class="ds-cell" style="grid-template-columns:minmax(0,1fr);grid-template-areas:none"><div class="when" style="grid-area:auto">${dt(r.date)} · ${esc(period(r.period))}${r.taught_by ? ` <span class="ds-chip ok">taught by ${esc(r.taught_by)}</span>` : ''}${r.held ? ' <span class="ds-chip warn">held</span>' : ''}</div>
          <div class="what" style="grid-area:auto">${r.lessons.length ? r.lessons.map(l => esc(l.topic || 'Lesson') + (l.chapter ? ` <i>${esc(l.chapter)}</i>` : '')).join('<br>') : '<span class="ds-note">No lesson in this class</span>'}</div></div>`).join('') : '<p class="ds-note">No classes have passed yet.</p>'}`).join('') : '<p class="ds-note" style="margin-top:1rem">Nothing has been planned for this section and subject yet.</p>'}
      ${h.terms.length ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-top:.8rem"><button type="button" class="ds-btn" data-hprint>Print / Save as PDF</button><button type="button" class="ds-btn" data-hcsv>Download CSV</button></div>` : ''}
      <button type="button" class="ds-btn" style="margin-top:.5rem;width:100%" data-close>Close</button>`, box => {
        const cols = ['Session', 'Term', 'Date', 'Period', 'Chapter', 'Lesson', 'Status', 'Taught by'];
        const rows = [];
        h.terms.forEach(t => t.rows.forEach(r => rows.push([t.session, t.term, fullDate(r.date), period(r.period), uniq(r.lessons.map(l => l.chapter)), r.lessons.map(l => (l.topic || 'Lesson') + portionText(l)).join('; '), r.held ? 'Held' : r.taught_by ? 'Taught' : 'Planned and over', r.taught_by || ''])));
        const doc = { title: `Past classes: ${className} · ${part}`, sub: 'Classes that are over, kept for review', cols, rows };
        const p = box.querySelector('[data-hprint]'), c = box.querySelector('[data-hcsv]');
        if (p) p.addEventListener('click', () => printDoc(doc)); if (c) c.addEventListener('click', () => downloadCsv(`past-classes-${className}-${part}.csv`, cols, rows));
      });
  }
  function close() { const s = document.querySelector('.ds-sheet'); if (s) s.remove(); }
  function sheet(html, wire) {
    close();
    const s = document.createElement('div'); s.className = 'ds-sheet'; s.innerHTML = `<div role="dialog" aria-modal="true">${html}</div>`;
    s.addEventListener('click', e => { if (e.target === s) close(); });
    document.body.appendChild(s); const inner = s.firstElementChild;
    inner.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    if (wire) wire(inner); return inner;
  }

  // ── term calendars (Cord, VP, Admin) ──────────────────────────────────────
  const blankTerm = () => ({ name: '', start_date: '', end_date: '', exam_name: '', exam_start: '', exam_end: '', off_dates: [] });
  async function drawCalendars(edit) {
    if (edit === undefined) { loading(); try { boot = await call('bootstrap'); } catch (e) { return fail(e); } }
    if (edit !== undefined && edit !== null) return calForm(edit);
    const by = new Map(); boot.calendars.forEach(c => (by.get(c.session) || by.set(c.session, []).get(c.session)).push(c));
    let rot = { pairs: [], days: [] }; try { rot = await call('rotation_get'); } catch (e) { /* the panel still opens */ }
    const el = frame(`<div class="ds-bar"><button type="button" class="ds-btn pri" data-new>New term calendar</button></div>
      <div class="ds-panel" data-rot style="margin-bottom:.8rem"></div>
      <div class="ds-note">A calendar says which classes (or which student group) follow which terms, and when the exams are. Holidays always come from the academic calendar.</div>
      ${[...by.entries()].map(([ses, list]) => `<div class="ds-h">Session ${esc(ses)}</div><div class="ds-grid">${list.map(c => `<div class="ds-card"><div><h4>${esc(c.name)}</h4><div class="ds-sub">${c.group_id ? 'Group: ' + esc((boot.groups.find(g => g.id === c.group_id) || {}).name || '') : 'Classes: ' + esc((c.classes || []).join(', '))}</div></div>
        ${(c.terms || []).map(t => `<div class="ds-sub"><b>${esc(t.name)}</b>: ${dtl(t.start_date)} to ${dtl(t.end_date)}${t.exam_name ? ' · ' + esc(t.exam_name) : ''}</div>`).join('') || '<div class="ds-warn" style="margin:0">No terms yet.</div>'}
        <div style="display:flex;gap:.4rem"><button type="button" class="ds-btn sm" data-edit="${c.id}">Edit</button><button type="button" class="ds-btn sm bad" data-del="${c.id}">Delete</button></div></div>`).join('')}</div>`).join('') || '<p class="ds-note" style="margin-top:1rem">No term calendars yet.</p>'}`);
    rotPanel(el.querySelector('[data-rot]'), rot);
    on(el, '[data-new]', 'click', () => calForm(null));
    on(el, '[data-edit]', 'click', b => calForm(boot.calendars.find(c => c.id === Number(b.dataset.edit))));
    on(el, '[data-del]', 'click', b => guard(b, async () => {
      const id = Number(b.dataset.del); let r = await call('calendar_delete', { id });
      if (r.needs_confirm) { if (!window.confirm(`${plural(r.plans, 'lesson plan')} use this calendar and will be deleted with it. Delete anyway?`)) return; r = await call('calendar_delete', { id, confirm: true }); }
      toast('Calendar deleted.', 'success'); boot = await call('bootstrap'); drawCalendars();
    }));
  }
  // Rotating subjects: two subjects in one routine cell (Library/PS, P.Edu./CE ...). Days 1-15 the first runs and the second's
  // teacher is free, from the 16th the other way round. A day or a range of days can be set to any subject by hand.
  function rotPanel(host, rot) {
    const st = { pairs: (rot.pairs || []).map(p => ({ first: (p.first || []).join(', '), second: (p.second || []).join(', ') })), days: (rot.days || []).map(d => ({ ...d })) };
    const S = window.CCPC_SUBJECTS, subj = v => S.options([['Routine subjects', S.names('routine')]], v);
    S.load().then(() => { if (host.isConnected && !host.dataset.ready) { host.dataset.ready = '1'; draw(); } });
    const draw = () => {
      host.innerHTML = `<h3 style="margin:0 0 .3rem">Rotating subjects (Library/PS, P.Edu./CE ...)</h3>
        <div class="ds-note">When one routine period holds two subjects and two teachers, the first subject runs on days 1 to 15 of the month and the second subject's teacher is free (can be given an adjustment, no class counted). From the 16th it is the other way round.</div>
        <div class="ds-h">Subject pairs</div>
        ${st.pairs.map((p, i) => `<div class="ds-f" style="margin:.3rem 0;align-items:end"><label>Days 1 to 15<select data-pf="${i}">${subj(p.first)}</select></label><label>From the 16th<select data-ps="${i}">${subj(p.second)}</select></label><div><button type="button" class="ds-btn sm bad" data-rmpair="${i}">Remove</button></div></div>`).join('') || '<div class="ds-sub">No pairs.</div>'}
        <button type="button" class="ds-btn sm" data-addpair>Add a pair</button>
        <div class="ds-h">Special days</div>
        <div class="ds-note">Use another subject for one day or a range of days (for example Library on a day when P.Edu. is not held). Adjustments and class counts follow it.</div>
        ${st.days.map((d, i) => `<div class="ds-f" style="margin:.3rem 0;align-items:end"><label>From<input type="date" data-df="${i}" value="${esc(String(d.from || '').slice(0, 10))}"></label><label>To (same day if empty)<input type="date" data-dt="${i}" value="${esc(String(d.to || '').slice(0, 10))}"></label><label>Subject<select data-ds="${i}">${subj(d.subject || '')}</select></label><div><button type="button" class="ds-btn sm bad" data-rmday="${i}">Remove</button></div></div>`).join('') || '<div class="ds-sub">No special days set.</div>'}
        <div style="display:flex;gap:.4rem;margin-top:.4rem"><button type="button" class="ds-btn sm" data-addday>Add a special day</button><button type="button" class="ds-btn sm pri" data-rotsave>Save</button></div>`;
      const read = () => {
        st.pairs.forEach((p, i) => { p.first = host.querySelector(`[data-pf="${i}"]`).value; p.second = host.querySelector(`[data-ps="${i}"]`).value; });
        st.days.forEach((d, i) => { d.from = host.querySelector(`[data-df="${i}"]`).value; d.to = host.querySelector(`[data-dt="${i}"]`).value; d.subject = host.querySelector(`[data-ds="${i}"]`).value.trim(); });
      };
      on(host, '[data-addpair]', 'click', () => { read(); st.pairs.push({ first: '', second: '' }); draw(); });
      on(host, '[data-rmpair]', 'click', b => { read(); st.pairs.splice(Number(b.dataset.rmpair), 1); draw(); });
      on(host, '[data-addday]', 'click', () => { read(); st.days.push({ from: '', to: '', subject: '' }); draw(); });
      on(host, '[data-rmday]', 'click', b => { read(); st.days.splice(Number(b.dataset.rmday), 1); draw(); });
      on(host, '[data-rotsave]', 'click', b => guard(b, async () => {
        read();
        const r = await call('rotation_set', { pairs: st.pairs.map(p => ({ first: p.first.split(','), second: p.second.split(',') })), days: st.days.filter(d => d.from || d.subject) });
        st.pairs = (r.pairs || []).map(p => ({ first: p.first.join(', '), second: p.second.join(', ') })); st.days = r.days || [];
        toast('Saved.', 'success'); draw();
      }));
    };
    draw();
  }
  function calForm(cal) {
    const c = cal ? JSON.parse(JSON.stringify(cal)) : { name: '', session: boot.sessions[0] || String(new Date().getFullYear()), classes: [], group_id: null, terms: [blankTerm()] };
    const termHtml = (t, i) => `<div class="ds-term" data-t="${i}"><div class="g">
      <label>Term name<input data-f="name" value="${esc(t.name)}" placeholder="First term"></label>
      <label>Starts<input type="date" data-f="start_date" value="${esc(String(t.start_date || '').slice(0, 10))}"></label>
      <label>Ends<input type="date" data-f="end_date" value="${esc(String(t.end_date || '').slice(0, 10))}"></label>
      <label>Exam name<input data-f="exam_name" value="${esc(t.exam_name || '')}" placeholder="Half yearly"></label>
      <label>Exam starts<input type="date" data-f="exam_start" value="${esc(String(t.exam_start || '').slice(0, 10))}"></label>
      <label>Exam ends<input type="date" data-f="exam_end" value="${esc(String(t.exam_end || '').slice(0, 10))}"></label></div>
      <label style="margin-top:.55rem;display:flex;flex-direction:column;gap:.25rem;font-size:11px;font-weight:800;color:#64748b">Other days with no class, only for these classes (dates like 2027-03-15, comma separated)<input data-f="off" value="${esc((t.off_dates || []).map(d => String(d).slice(0, 10)).join(', '))}"></label>
      <div style="margin-top:.5rem"><button type="button" class="ds-btn sm bad" data-rmterm="${i}">Remove this term</button></div></div>`;
    const el = frame(`<div class="ds-panel"><h3>${cal ? 'Edit' : 'New'} term calendar</h3>
      <div class="ds-f"><label>Name<input data-n="name" value="${esc(c.name)}" placeholder="Class Six to Eight 2027"></label><label>Session (year)<input data-n="session" value="${esc(c.session)}" placeholder="2027"></label>
      <label>For a student group instead of classes<select data-n="group"><option value="">No, for whole classes</option>${boot.groups.map(g => `<option value="${g.id}" ${c.group_id === g.id ? 'selected' : ''}>${esc(g.name)} · ${esc(g.session)}</option>`).join('')}</select></label></div>
      <div data-classes><div class="ds-note" style="margin-bottom:.4rem">Classes that follow this calendar</div><div class="ds-pick">${boot.grades.map(g => `<label><input type="checkbox" value="${esc(g)}" ${(c.classes || []).includes(g) ? 'checked' : ''}>${esc(g)}</label>`).join('')}</div></div>
      <div class="ds-h">Terms</div>
      <div class="ds-f" style="grid-template-columns:1fr"><label>Find exam in calendar<input type="search" data-find placeholder="Half yearly, CT-1, pre-test, class X…" autocomplete="off"></label></div><div data-found></div>
      <div data-terms>${(c.terms || []).map(termHtml).join('')}</div>
      <button type="button" class="ds-btn sm" data-addterm>Add a term</button>
      <div class="ds-foot"><span class="n">Holidays are never typed here. They come from the academic calendar.</span><button type="button" class="ds-btn" data-cancel>Cancel</button><button type="button" class="ds-btn pri" data-save>Save</button></div></div>`);
    const read = () => {
      c.name = el.querySelector('[data-n=name]').value; c.session = el.querySelector('[data-n=session]').value;
      c.group_id = el.querySelector('[data-n=group]').value ? Number(el.querySelector('[data-n=group]').value) : null;
      c.classes = [...el.querySelectorAll('[data-classes] input:checked')].map(i => i.value);
      const old = c.terms || []; c.terms = [...el.querySelectorAll('[data-t]')].map((n, i) => {
        const g = f => n.querySelector(`[data-f=${f}]`).value.trim();
        return { id: (old[i] || {}).id, name: g('name'), start_date: g('start_date'), end_date: g('end_date'), exam_name: g('exam_name'), exam_start: g('exam_start'), exam_end: g('exam_end'), off_dates: g('off').split(/[,\s]+/).filter(Boolean) };
      });
    };
    // search the academic calendar and add an exam as a term
    let exams = null;
    const find = el.querySelector('[data-find]'), found = el.querySelector('[data-found]');
    const day = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const show = async () => {
      const year = el.querySelector('[data-n=session]').value;
      const classes = [...el.querySelectorAll('[data-classes] input:checked')].map(i => i.value), wanted = classes[0] || '';
      try { if (!exams || exams.year !== year || exams.wanted !== wanted) exams = { year, wanted, list: (await call('exam_search', { session: year, classes })).exams }; }
      catch (e) { found.innerHTML = `<div class="ds-err">${esc(e.message)}</div>`; return; }
      const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
      const list = exams.list.filter(x => words.every(w => (x.title + ' ' + x.name).toLowerCase().replace(/-/g, '').includes(w.replace(/-/g, ''))));
      found.innerHTML = list.length ? list.map((x, i) => `<div class="ds-card" style="margin-bottom:.4rem"><div><h4>${esc(x.title)}</h4><div class="ds-sub">${dtl(x.start)} to ${dtl(x.end)}</div></div><button type="button" class="ds-btn sm" data-take="${i}">Add as term</button></div>`).join('') : `<p class="ds-note">No exam in the ${esc(year)} calendar matches.</p>`;
      on(found, '[data-take]', 'click', b => {
        const x = list[Number(b.dataset.take)];
        read(); c.terms = c.terms.filter(t => t.id || t.name || t.start_date);
        const before = c.terms.filter(t => t.exam_end && t.exam_end < x.start).map(t => t.exam_end).sort().pop();
        const from = before ? day(before, 1) : x.start.slice(0, 4) + '-01-01', to = day(x.start, -1);
        c.terms.push({ name: x.name, start_date: from <= to ? from : x.start, end_date: from <= to ? to : x.start, exam_name: x.name, exam_start: x.start, exam_end: x.end, off_dates: [] });
        c.terms.sort((a, b2) => String(a.start_date).localeCompare(String(b2.start_date)));
        calForm2(c, cal); toast('Added. Check the dates, then press Save.', 'success');
      });
    };
    find.addEventListener('focus', show); find.addEventListener('input', show);
    on(el, '[data-addterm]', 'click', () => { read(); c.terms.push(blankTerm()); calForm2(c, cal); });
    on(el, '[data-rmterm]', 'click', b => guard(b, async () => {
      read(); const i = Number(b.dataset.rmterm), t = c.terms[i];
      if (t.id) { let r = await call('term_delete', { id: t.id }); if (r.needs_confirm) { if (!window.confirm(`${plural(r.plans, 'lesson plan')} use this term and will be deleted with it. Delete anyway?`)) return; await call('term_delete', { id: t.id, confirm: true }); } }
      c.terms.splice(i, 1); calForm2(c, cal);
    }));
    on(el, '[data-cancel]', 'click', () => drawCalendars());
    on(el, '[data-save]', 'click', b => guard(b, async () => {
      read(); const body = { id: cal && cal.id, name: c.name, session: c.session, classes: c.group_id ? c.classes : c.classes, group_id: c.group_id, terms: c.terms };
      await call('calendar_save', body); toast('Calendar saved.', 'success'); boot = await call('bootstrap'); drawCalendars();
    }));
  }
  const calForm2 = (c, cal) => { const keep = { ...c, id: cal && cal.id }; calForm(Object.assign(keep, {})); };

  // ── student groups ────────────────────────────────────────────────────────
  async function drawGroups(edit) {
    if (edit === undefined) { loading(); try { boot = await call('bootstrap'); } catch (e) { return fail(e); } }
    if (edit !== undefined && edit !== null) return groupForm(edit);
    const el = frame(`<div class="ds-bar"><button type="button" class="ds-btn pri" data-new>New student group</button></div>
      <div class="ds-note">A group is a set of students who follow their own term table, for example a scholarship batch, weak students or extra-ordinary students. Pick the group on a term calendar.</div>
      <div class="ds-grid" style="margin-top:.8rem">${boot.groups.map(g => `<div class="ds-card"><div><h4>${esc(g.name)}</h4><div class="ds-sub">Session ${esc(g.session)} · ${plural(g.count, 'student')}${g.note ? '<br>' + esc(g.note) : ''}</div></div>
        <div style="display:flex;gap:.4rem"><button type="button" class="ds-btn sm" data-edit="${g.id}">Edit</button><button type="button" class="ds-btn sm bad" data-del="${g.id}">Delete</button></div></div>`).join('') || '<p class="ds-note">No groups yet.</p>'}</div>`);
    on(el, '[data-new]', 'click', () => groupForm(null));
    on(el, '[data-edit]', 'click', b => groupForm(boot.groups.find(g => g.id === Number(b.dataset.edit))));
    on(el, '[data-del]', 'click', b => guard(b, async () => {
      const id = Number(b.dataset.del); let r = await call('group_delete', { id });
      if (r.needs_confirm) { if (!window.confirm(`${plural(r.calendars, 'term calendar')} use this group and will lose it. Delete anyway?`)) return; await call('group_delete', { id, confirm: true }); }
      toast('Group deleted.', 'success'); boot = await call('bootstrap'); drawGroups();
    }));
  }
  async function groupForm(g) {
    let members = [];
    if (g) { loading(); try { members = (await call('group_members', { id: g.id })).students; } catch (e) { return fail(e); } }
    const picked = new Map(members.map(m => [m.id, m]));
    const el = frame(`<div class="ds-panel"><h3>${g ? 'Edit' : 'New'} student group</h3>
      <div class="ds-f"><label>Name<input data-n="name" value="${esc(g ? g.name : '')}" placeholder="Junior scholarship batch"></label><label>Session (year)<input data-n="session" value="${esc(g ? g.session : (boot.sessions[0] || ''))}"></label><label>Note<input data-n="note" value="${esc(g && g.note || '')}"></label></div>
      <div class="ds-h">Add students</div>
      <div class="ds-f"><label>Class<input data-q="class" placeholder="Six"></label><label>Section<input data-q="section" placeholder="A"></label><label>Name contains<input data-q="q"></label></div>
      <button type="button" class="ds-btn sm" data-find>Find students</button>
      <div data-found style="margin-top:.6rem"></div>
      <div class="ds-h">In this group (<span data-count>0</span>)</div><div data-list></div>
      <div class="ds-foot"><span class="n">Only Cord, VP and Admin can change groups.</span><button type="button" class="ds-btn" data-cancel>Cancel</button><button type="button" class="ds-btn pri" data-save>Save</button></div></div>`);
    const list = () => {
      el.querySelector('[data-count]').textContent = picked.size;
      el.querySelector('[data-list]').innerHTML = picked.size ? [...picked.values()].map(s => `<div class="ds-cell" style="grid-template-columns:minmax(0,1fr) auto"><div class="what">${esc(s.name)}<i>Class ${esc(s.class)} ${esc(s.section || '')}</i></div><button type="button" class="ds-btn sm bad" data-rm="${esc(s.id)}">Remove</button></div>`).join('') : '<p class="ds-note">No students yet.</p>';
      on(el, '[data-rm]', 'click', b => { picked.delete(b.dataset.rm); list(); });
    };
    list();
    on(el, '[data-find]', 'click', b => guard(b, async () => {
      const q = {}; el.querySelectorAll('[data-q]').forEach(i => { q[i.dataset.q] = i.value.trim(); });
      const r = await call('students_find', q), out = el.querySelector('[data-found]');
      out.innerHTML = r.students.length ? `<div class="ds-note">${plural(r.students.length, 'student')} found.</div><button type="button" class="ds-btn sm" data-addall>Add all of them</button>${r.students.map(s => `<label class="ds-ls"><input type="checkbox" data-add="${esc(s.id)}" ${picked.has(s.id) ? 'checked' : ''}><span>${esc(s.name)} <span class="ds-note">Class ${esc(s.class)} ${esc(s.section || '')}</span></span></label>`).join('')}` : '<p class="ds-note">Nobody found. Fill in at least a class, a section or part of a name.</p>';
      const byId = new Map(r.students.map(s => [s.id, s]));
      on(out, '[data-add]', 'change', i => { if (i.checked) picked.set(i.dataset.add, byId.get(i.dataset.add)); else picked.delete(i.dataset.add); list(); });
      on(out, '[data-addall]', 'click', () => { r.students.forEach(s => picked.set(s.id, s)); out.querySelectorAll('[data-add]').forEach(i => { i.checked = true; }); list(); });
    }));
    on(el, '[data-cancel]', 'click', () => drawGroups());
    on(el, '[data-save]', 'click', b => guard(b, async () => {
      const v = n => el.querySelector(`[data-n=${n}]`).value;
      await call('group_save', { id: g && g.id, name: v('name'), session: v('session'), note: v('note'), student_ids: [...picked.keys()] });
      toast('Group saved.', 'success'); boot = await call('bootstrap'); drawGroups();
    }));
  }

  // ── subject links ─────────────────────────────────────────────────────────
  async function drawLinks() {
    loading();
    let l, o;
    try { [l, o] = await Promise.all([call('link_list'), call('link_options')]); } catch (e) { return fail(e); }
    links = l;
    const opt = `<option value="">Choose a book…</option>${o.books.map((b, i) => `<option value="${i}">Class ${esc(b.syllabus_class)} · ${esc(b.book)} · ${esc(String(b.version).replace(' Version', ''))}</option>`).join('')}`;
    const mgr = boot && boot.me.manager;
    const el = frame(`<div class="ds-note">The routine uses short names like "Bangla 1st" or "BGS". Each one is linked once to the real NCTB book in the Syllabus, so the system knows which lessons belong to it.</div>
      <div class="ds-h">Waiting to be linked (${l.unlinked.length})</div>
      ${l.unlinked.length ? `<div class="ds-grid">${l.unlinked.map((u, i) => `<div class="ds-card"><h4>${dot(u.subject_part)}Class ${esc(u.routine_class)} · ${esc(u.subject_part)}${u.for_version ? ' (English Version)' : ''}</h4><select data-pick="${i}">${opt}</select><button type="button" class="ds-btn sm pri" data-link="${i}">Link</button></div>`).join('')}</div>` : '<p class="ds-note">Every subject in the routine is linked.</p>'}
      <div class="ds-h">Linked (${l.links.length})</div>
      <div class="ds-grid">${l.links.map(k => `<div class="ds-card"><h4>${dot(k.subject_part)}Class ${esc(k.routine_class)} · ${esc(k.subject_part)}${k.for_version ? ' (English Version)' : ''}</h4><div class="ds-sub">${esc(k.book)} · Class ${esc(k.syllabus_class)} · ${esc(String(k.version).replace(' Version', ''))}</div>
        ${mgr ? `<button type="button" class="ds-btn sm bad" data-unlink="${k.id}">Remove the link</button>` : ''}</div>`).join('') || '<p class="ds-note">None yet.</p>'}</div>`);
    on(el, '[data-link]', 'click', b => guard(b, async () => {
      const i = Number(b.dataset.link), u = l.unlinked[i], pick = el.querySelector(`[data-pick="${i}"]`).value;
      if (pick === '') { toast('Choose a book first.', 'error'); return; }
      const bk = o.books[Number(pick)];
      await call('link_save', { routine_class: u.routine_class, subject_part: u.subject_part, syllabus_class: bk.syllabus_class, book: bk.book, version: bk.version, for_version: u.for_version });
      toast('Linked.', 'success'); drawLinks();
    }));
    on(el, '[data-unlink]', 'click', b => guard(b, async () => { if (!window.confirm('Remove this link? Plans that use it keep their lessons.')) return; await call('link_delete', { id: Number(b.dataset.unlink) }); drawLinks(); }));
  }


  // ── printing and exporting: the browser's print dialog (Save as PDF) and CSV ─────────────────────
  const fullDate = d => { const x = new Date(String(d).slice(0, 10) + 'T00:00:00Z'); return isNaN(x) ? String(d) : `${DAY[x.getUTCDay()]} ${x.getUTCDate()} ${MON[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
  const uniq = list => [...new Set(list.filter(Boolean))].join('; ');
  function printDoc(doc) {
    const rows = doc.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.title)}</title><style>
      @page{size:A4 landscape;margin:12mm}
      body{font-family:'Segoe UI','Noto Sans Bengali','Nirmala UI',Arial,sans-serif;font-size:11px;color:#111;margin:0}
      h1{font-size:17px;margin:0 0 2px} .sub{color:#444;margin:0 0 8px;font-size:11px}
      table{width:100%;border-collapse:collapse} th,td{border:1px solid #888;padding:4px 6px;vertical-align:top;text-align:left}
      th{background:#eee;font-size:10px;text-transform:uppercase;letter-spacing:.03em} thead{display:table-header-group} tr{page-break-inside:avoid}
      .foot{margin-top:8px;color:#555;font-size:10px}
      @media screen and (max-width:700px){body{padding:8px}table{font-size:10px}}
    </style></head><body><h1>${esc(doc.title)}</h1><p class="sub">${esc(doc.sub || '')}</p>
    <table><thead><tr>${doc.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${doc.cols.length}">Nothing planned for this selection.</td></tr>`}</tbody></table>
    <p class="foot">Printed on ${esc(new Date().toLocaleString('en-GB'))} · ${doc.rows.length} row${doc.rows.length === 1 ? '' : 's'}</p></body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' }), url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (!win) {                                           // the app shell cannot open windows: hand the page over as a file
      if (typeof window._ccpcShareOrDownload === 'function') window._ccpcShareOrDownload('lesson-plan.html', 'text/html;charset=utf-8', blob);
      else { const a = document.createElement('a'); a.href = url; a.download = 'lesson-plan.html'; document.body.appendChild(a); a.click(); a.remove(); }
      setTimeout(() => URL.revokeObjectURL(url), 5000); return;
    }
    win.focus(); setTimeout(() => { try { win.print(); } catch (e) { /* the page stays open to print by hand */ } setTimeout(() => URL.revokeObjectURL(url), 60000); }, 800);
  }
  function downloadCsv(name, cols, rows) {
    const cell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const text = '\uFEFF' + [cols, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    if (typeof window._ccpcShareOrDownload === 'function') return window._ccpcShareOrDownload(name.replace(/[^\w.\- ]+/g, '_'), 'text/csv;charset=utf-8', blob);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[^\w.\- ]+/g, '_'); document.body.appendChild(a); a.click(); a.remove();
  }

  // ── Print plan: any class, subject or teacher, for a stretch of dates ──────────────────────────────
  const prState = { opt: null, from: '', to: '', cls: '', subj: '', teacher: '', data: null };
  const prCols = ['Date', 'Period', 'Class', 'Subject', 'Teacher', 'Chapter', 'Lesson', 'Status'];
  const prRow = r => [fullDate(r.date), period(r.period), r.class_name, r.subject, r.teachers.join(', '), uniq(r.lessons.map(l => l.chapter)), r.lessons.map(l => (l.topic || 'Lesson') + portionText(l)).join('; ') || (r.state === 'held' ? 'Held, lesson moved on' : ''), r.state_text + (r.hidden ? ' (hidden from students)' : '')];
  async function drawPrint() {
    if (!prState.opt) { loading(); try { prState.opt = await call('print_options'); } catch (e) { return fail(e); } }
    const o = prState.opt, mgr = boot && boot.me.manager;
    if (!prState.from) { prState.from = o.today; prState.to = (() => { const x = new Date(o.today + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 30); return x.toISOString().slice(0, 10); })(); if (!mgr) prState.teacher = o.me; }
    const sel = (name, list, cur, any) => `<select data-pr="${name}"><option value="">${any}</option>${list.map(v => `<option value="${esc(v.v)}" ${String(cur) === String(v.v) ? 'selected' : ''}>${esc(v.t)}</option>`).join('')}</select>`;
    const el = frame(`<div class="ds-panel"><h3>Print or export the lesson plan</h3>
      <div class="ds-sub">Pick the dates and, if you like, a class, a subject or a teacher. You get a printable page (use Save as PDF) and a CSV file.</div>
      <div class="ds-f"><label>From<input type="date" data-pr="from" value="${esc(prState.from)}"></label><label>To<input type="date" data-pr="to" value="${esc(prState.to)}"></label>
        <label>Class${sel('cls', o.classes.map(c => ({ v: c, t: c })), prState.cls, 'All classes')}</label>
        <label>Subject${sel('subj', o.subjects.map(c => ({ v: c, t: c })), prState.subj, 'All subjects')}</label>
        <label>Teacher${sel('teacher', [{ v: o.me, t: 'Me' }, ...o.teachers.filter(t => t.id !== o.me).map(t => ({ v: t.id, t: t.name + (t.short ? ' (' + t.short + ')' : '') }))], prState.teacher, 'Any teacher')}</label></div>
      <button type="button" class="ds-btn pri" data-show>Show the plan</button></div>
      <div data-prout></div>`);
    on(el, '[data-pr]', 'change', n => { prState[n.dataset.pr] = n.value; });
    on(el, '[data-show]', 'click', b => guard(b, async () => {
      const r = await call('print_plan', { from: prState.from, to: prState.to, class_name: prState.cls, subject_part: prState.subj, teacher_id: prState.teacher });
      prState.data = r; paintPrint(el.querySelector('[data-prout]'));
    }));
    if (prState.data) paintPrint(el.querySelector('[data-prout]'));
  }
  function paintPrint(out) {
    const d = prState.data, rows = d.rows.map(prRow), pick = [prState.cls, prState.subj, prState.teacher ? ((prState.opt.teachers.find(t => t.id === prState.teacher) || {}).name || '') : ''].filter(Boolean);
    const doc = { title: 'Lesson plan', sub: `${dtl(d.from)} to ${dtl(d.to)}${pick.length ? ' · ' + pick.join(' · ') : ''}`, cols: prCols, rows };
    if (!rows.length) { out.innerHTML = '<div class="ds-warn">No planned classes found for these choices. Plans must be saved in the planner first.</div>'; return; }
    out.innerHTML = `<div class="ds-bar"><b style="color:#0f172a;font-size:13px">${plural(rows.length, 'class', 'classes')}</b>${d.truncated ? '<span class="ds-chip warn">Only the first 5,000 are shown. Pick a shorter period.</span>' : ''}
        <button type="button" class="ds-btn pri sm" data-print>Print / Save as PDF</button><button type="button" class="ds-btn sm" data-csv>Download CSV</button></div>
      <div class="ds-pr-desk" style="overflow-x:auto"><table class="ds-table"><thead><tr>${prCols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <div class="ds-pr-phone">${d.rows.map((r, i) => `<div class="ds-pr-card"><div style="display:flex;justify-content:space-between;gap:.5rem"><b>${esc(r.class_name)} · ${esc(r.subject)}</b><span class="ds-chip ${r.state === 'taught' ? 'ok' : r.state === 'held' ? 'warn' : 'mute'}">${esc(r.state_text)}</span></div>
        <div class="m">${esc(fullDate(r.date))} · ${esc(period(r.period))}${r.teachers.length ? ' · ' + esc(r.teachers.join(', ')) : ''}</div><div>${esc(rows[i][6])}</div>${rows[i][5] ? `<div class="m"><i>${esc(rows[i][5])}</i></div>` : ''}</div>`).join('')}</div>`;
    out.querySelector('[data-print]').addEventListener('click', () => printDoc(doc));
    out.querySelector('[data-csv]').addEventListener('click', () => downloadCsv(`lesson-plan-${d.from}-to-${d.to}.csv`, prCols, rows));
  }

  // ── entry ─────────────────────────────────────────────────────────────────
  async function mount(container, opts) {
    root = container; opts = opts || {};
    try { boot = await call('bootstrap'); } catch (e) { root.innerHTML = '<div style="padding:3rem 0;text-align:center;font-weight:700;color:#b91c1c">' + esc(e.message) + '</div>'; return; }
    if (opts.class_name && opts.subject_part) { tab = 'mine'; return openPlanner({ class_name: opts.class_name, subject_part: opts.subject_part }); }
    go(opts.tab || 'mine');
  }
  window.CCPCDistribute = { mount };
})();
