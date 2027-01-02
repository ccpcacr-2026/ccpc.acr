// The whole routine of one weekday, by teacher (with class counts) or by class. Used by the Routine page of the portal
// and by the open page /adjustments, so both always look the same. Data: getDayRoutine (server). The phone is drawn separately.
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
  const PERIODS = ['1st', '2nd', '3rd', '4th/junior tiffin', '4th/senior tiffin', '5th', '6th', '7th'];
  const TITLES = { teachers: 'Teacher routine', classes: 'Class routine' };
  const isLib = s => /^library/i.test(String(s || '').trim());
  // same colours as the weekly routine (_wkPal in app.js): one subject, one colour
  const PAL = [['#dbeafe', '#1e3a8a'], ['#dcfce7', '#14532d'], ['#fef3c7', '#78350f'], ['#fce7f3', '#831843'], ['#ede9fe', '#4c1d95'], ['#ffedd5', '#7c2d12'], ['#cffafe', '#164e63'], ['#fee2e2', '#7f1d1d'], ['#e0e7ff', '#312e81'], ['#ecfccb', '#365314'], ['#fae8ff', '#701a75'], ['#ccfbf1', '#134e4a']];
  const pal = subj => { const s = String(subj || '').split('/')[0].toLowerCase().replace(/[^a-z0-9ঀ-৿]+/g, ''); let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return PAL[h % PAL.length]; };
  const today = () => { const d = new Date(Date.now() + 6 * 3600000).getUTCDay(); return d < 5 ? d : 0; }; // Bangladesh time; Friday and Saturday show Sunday

  // data = { teachers: [{code, name}], classes: [name], slots: [[day, class index, period index, subject, 'AB/CD']] }
  // -> { cols: period indexes in use, rows: [{ no, code, name, cells: {period: [[text, subject]]}, all: [3], noLib: [3] }] }
  function model(data, view, day) {
    const cols = PERIODS.map((_, i) => i).filter(i => data.slots.some(s => s[2] === i));
    const slots = data.slots.filter(s => s[0] === day);
    if (view === 'classes') {
      return { cols, rows: data.classes.map((c, i) => {
        const cells = {}; slots.filter(s => s[1] === i).forEach(s => { (cells[s[2]] = cells[s[2]] || []).push([s[4], s[3]]); });
        return { no: i + 1, code: c, name: '', cells };
      }) };
    }
    const by = new Map(data.teachers.map(t => [t.code.toLowerCase(), {}]));
    slots.forEach(s => String(s[4]).split('/').forEach(c => { const cells = by.get(c.toLowerCase()); if (cells) (cells[s[2]] = cells[s[2]] || []).push([data.classes[s[1]], s[3]]); }));
    return { cols, rows: data.teachers.map((t, i) => {
      const cells = by.get(t.code.toLowerCase());
      // a period counts once, also when two classes sit together
      const upTo = (last, all) => Object.keys(cells).filter(p => +p <= last && (all || cells[p].some(x => !isLib(x[1])))).length;
      return { no: i + 1, code: t.code, name: t.name, cells, all: [2, 5, 7].map(l => upTo(l, true)), noLib: [2, 5, 7].map(l => upTo(l, false)) };
    }) };
  }
  const perName = (i, section) => (i === 3 ? '4th <small>junior tiffin</small>' : i === 4 ? (section === 'school' ? '4th <small>senior tiffin</small>' : '4th') : PERIODS[i]);

  function table(m, view, section, names, print) {
    const T = view === 'teachers';
    const cell = l => (l || []).map(x => { const c = pal(x[1]), t = `<b>${esc(x[0])}</b>; ${esc(x[1])}`; return print ? `<div>${t}</div>` : `<div class="dr-c" style="background:${c[0]};color:${c[1]}">${t}</div>`; }).join('');
    const head = `<tr><th rowspan="${T ? 2 : 1}" class="n">SL</th><th rowspan="${T ? 2 : 1}" class="w">${T ? 'Teacher' : 'Class'}</th>${m.cols.map(i => `<th rowspan="${T ? 2 : 1}">${perName(i, section)}</th>`).join('')}${T ? '<th colspan="3">Classes up to</th><th colspan="3">Without Lib/PS</th></tr><tr>' + ['3rd', '5th', '7th', '3rd', '5th', '7th'].map(x => `<th class="n">${x}</th>`).join('') : ''}</tr>`;
    const rows = m.rows.map(r => `<tr><td class="n">${r.no}</td><td class="w"><b>${esc(r.code)}</b>${T && names && r.name !== r.code ? ` <span>${esc(r.name)}</span>` : ''}</td>${m.cols.map(i => `<td>${cell(r.cells[i])}</td>`).join('')}${T ? r.all.concat(r.noLib).map((n, i) => `<td class="n k${i % 3 === 2 ? ' tot' : ''}">${n}</td>`).join('') : ''}</tr>`).join('');
    return `<table class="dr-t"><thead>${head}</thead><tbody>${rows || `<tr><td colspan="${m.cols.length + 8}" class="n">Nothing found.</td></tr>`}</tbody></table>`;
  }
  function cards(m, view, section, names, nameOf) {
    return m.rows.map(r => {
      const used = m.cols.filter(i => r.cells[i]);
      const body = used.map(i => r.cells[i].map(x => { const c = pal(x[1]); const who = view === 'classes' && names ? String(x[0]).split('/').map(k => nameOf(k)).join(' / ') : x[0]; return `<div class="dr-l"><span>${perName(i, section)}</span><div class="dr-c" style="background:${c[0]};color:${c[1]}"><b>${esc(view === 'classes' ? x[1] : who)}</b> ${esc(view === 'classes' ? who : x[1])}</div></div>`; }).join('')).join('');
      const k = view === 'teachers' ? `<em>${r.all[2]} ${r.all[2] === 1 ? 'class' : 'classes'}${r.noLib[2] !== r.all[2] ? ` (${r.noLib[2]} without Lib/PS)` : ''}</em>` : '';
      return `<div class="dr-card"><div class="dr-h"><b>${esc(r.code)}${view === 'teachers' && names && r.name !== r.code ? ` <span>${esc(r.name)}</span>` : ''}</b>${k}</div>${body || '<div class="dr-no">No class on this day</div>'}${view === 'teachers' && used.length ? `<div class="dr-k">Up to 3rd: ${r.all[0]} · up to 5th: ${r.all[1]} · up to 7th: ${r.all[2]}</div>` : ''}</div>`;
    }).join('') || '<div class="dr-msg">Nothing found.</div>';
  }

  const CSS = '.dr{font-size:12px;color:#0f172a}.dr *{box-sizing:border-box}.dr-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px}'
    + '.dr-bar button{background:#fff;color:#0f172a;border:2px solid #64748b;border-radius:10px;font-weight:800;font-size:12.5px;font-family:inherit;padding:0 12px;min-height:36px;cursor:pointer}.dr-bar button:hover{background:#dbeafe;border-color:#1d4ed8}'
    + '.dr-bar button[aria-pressed=true]{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.dr-bar .v button[aria-pressed=true]{background:#0f766e;border-color:#0f766e}.dr-bar .s button[aria-pressed=true]{background:#1e293b;border-color:#1e293b}'
    + '.dr-bar>div{display:flex;gap:4px}.dr-bar input{flex:1 1 150px;min-width:0;max-width:260px;min-height:36px;border:2px solid #64748b;border-radius:10px;padding:0 10px;font-weight:600;font-size:13px;font-family:inherit;background:#fff;color:#0f172a}'
    + '.dr-bar button:focus-visible,.dr-bar input:focus-visible{outline:3px solid #f59e0b;outline-offset:2px}'
    + '.dr-box{overflow:auto;max-height:calc(100vh - 210px);border:1px solid #cbd5e1;border-radius:10px;background:#fff}.dr-t{width:100%;border-collapse:separate;border-spacing:0;font-size:11.5px;line-height:1.2}'
    + '.dr-t thead{position:sticky;top:0;z-index:2}.dr-t th{border:0;background:#334155;color:#fff;font-weight:900;padding:4px 5px;border-right:1px solid #64748b;border-bottom:1px solid #64748b;text-align:center}.dr-t th small{display:block;font-size:9px;font-weight:700}'
    + '.dr-t td{padding:2px 3px;border:0;border-right:1px solid #e2e8f0;border-bottom:1px solid #cbd5e1;height:26px}.dr-t tbody tr:nth-child(even) td{background:#f8fafc}.dr-t tbody tr:hover td{background:#eef2ff}.dr-t .n{text-align:center;width:30px}.dr-t .w{text-align:left;padding-left:7px;white-space:nowrap}.dr-t .w span{font-weight:600;color:#334155;font-size:11px}'
    + '.dr-t .k{font-weight:900}.dr-t .tot{color:#0f766e;background:#ccfbf1!important}.dr-c{border-radius:6px;padding:3px 6px;font-weight:700;margin:1px 0}.dr-c b{font-weight:900}'
    + '.dr-card{background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:9px 10px;margin-bottom:8px}.dr-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:14px;margin-bottom:5px}.dr-h b{font-weight:900}.dr-h span{font-weight:700;font-size:13px}.dr-h em{font-style:normal;font-weight:900;font-size:12px;color:#0f766e;text-align:right;flex:none}'
    + '.dr-l{display:flex;gap:6px;align-items:center;margin-top:3px}.dr-l>span{width:62px;flex:none;font-size:12px;font-weight:900;color:#334155;line-height:1.1}.dr-l small{display:block;font-size:9.5px;font-weight:700}.dr-l .dr-c{flex:1;min-width:0;font-size:13px;overflow-wrap:anywhere;margin:0;padding:5px 8px}.dr-no{font-size:12px;font-weight:700;color:#64748b}.dr-k{margin-top:6px;font-size:11.5px;font-weight:700;color:#475569}'
    + '.dr-msg{text-align:center;font-weight:800;color:#475569;padding:28px 10px}.dr.ph .dr-bar>div{width:100%}.dr.ph .dr-bar button{flex:1 1 0;min-width:0;padding:0 4px;min-height:42px}.dr.ph .dr-bar input{max-width:none;min-height:42px;font-size:16px}.dr.ph .dr-bar .pr{flex:none;padding:0 14px}';
  const PRINT = '@page{size:A4 landscape;margin:7mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;color:#000;font-family:"Segoe UI",Roboto,Arial,sans-serif}@media screen{body{padding:8mm}}'
    + '.hd{position:relative;text-align:center;min-height:12mm;margin-bottom:3pt}.hd img{position:absolute;left:0;top:0;width:11mm;height:11mm;object-fit:contain}.hd h1,.hd h2{margin:0;line-height:1.25;font-weight:900}.hd h1{font-size:12pt}.hd h2{font-size:10pt}'
    + 'table{width:100%;border-collapse:collapse;font-size:7.5pt;line-height:1.12}th,td{border:1px solid #000;padding:1px 3px;vertical-align:middle}td{height:4.9mm}th{background:#e5e7eb;font-weight:900}th small{display:block;font-size:6pt;font-weight:700}.n{text-align:center;width:7mm}.w{text-align:left;white-space:nowrap}.w span{font-size:7pt}.tot{font-weight:900;background:#f1f5f9}thead{display:table-header-group}tr{break-inside:avoid}';

  // o = { load(section) -> Promise, sections: [{key, label}], section, view, day, switchView, phone(), names(), toast(text), change({section, view, day}) }
  function mount(el, o) {
    if (!document.getElementById('drCss')) { const st = document.createElement('style'); st.id = 'drCss'; st.textContent = CSS; document.head.appendChild(st); }
    const S = { section: o.section, view: o.view || 'teachers', day: o.day >= 0 && o.day < 5 ? o.day : today(), q: '', data: null, err: false };
    const pressed = (a, v, on, label) => `<button type="button" data-${a}="${v}" aria-pressed="${on}">${label}</button>`;
    const shown = () => {
      const m = model(S.data, S.view, S.day), q = S.q.trim().toLowerCase();
      if (q) m.rows = m.rows.filter(r => r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q));
      return m;
    };
    const nameOf = k => { const t = S.data.teachers.find(x => x.code.toLowerCase() === k.toLowerCase()); return t ? t.name : k; };
    function body() {
      const b = el.querySelector('[data-body]'); if (!b) return;
      if (!S.data) { b.innerHTML = `<div class="dr-msg">${S.err ? 'Could not load the routine. <button type="button" data-again style="min-height:40px;padding:0 14px;font-weight:900">Try again</button>' : 'Loading…'}</div>`; return; }
      const phone = o.phone(), m = shown();
      b.innerHTML = phone ? cards(m, S.view, S.section, o.names(), nameOf) : `<div class="dr-box">${table(m, S.view, S.section, o.names())}</div>`;
    }
    function paint() {
      const phone = o.phone();
      el.innerHTML = `<div class="dr${phone ? ' ph' : ''}"><div class="dr-bar">
        ${o.switchView ? `<div class="v">${Object.keys(TITLES).map(k => pressed('view', k, S.view === k, TITLES[k])).join('')}</div>` : ''}
        ${o.sections.length > 1 ? `<div class="s">${o.sections.map(s => pressed('sec', esc(s.key), S.section === s.key, esc(s.label))).join('')}</div>` : ''}
        <div>${DAYS.map((d, i) => pressed('day', i, S.day === i, phone ? d.slice(0, 3) : d)).join('')}</div>
        <div style="flex:1;min-width:0"><input type="search" data-q aria-label="Find" placeholder="${S.view === 'teachers' ? 'Find a teacher' : 'Find a class'}" value="${esc(S.q)}"><button type="button" class="pr" data-print>Print</button></div>
      </div><div data-body aria-live="polite"></div></div>`;
      body();
    }
    function load() {
      const sec = S.section; S.data = null; S.err = false; body();
      o.load(sec).then(r => { if (S.section !== sec) return; if (r && r.success) S.data = r; else S.err = true; }).catch(() => { if (S.section === sec) S.err = true; }).then(() => { if (S.section === sec) body(); });
    }
    function print() {
      if (!S.data) return;
      const w = window.open('', '_blank'); if (!w) { o.toast('Please allow pop-ups to print.'); return; }
      const sec = (o.sections.find(s => s.key === S.section) || {}).label || '', title = `${TITLES[S.view]} - ${DAYS[S.day]}`;
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${PRINT}</style></head><body><div class="hd"><img src="${location.origin}/logo.jpg" alt=""><h1>CHATTOGRAM CANTONMENT PUBLIC COLLEGE</h1><h2>${esc(sec)} · ${TITLES[S.view]} · ${DAYS[S.day]}</h2></div>${table(shown(), S.view, S.section, o.names(), true)}</body></html>`);
      w.document.close();
      const go = () => { w.focus(); w.print(); }, img = w.document.querySelector('img');
      if (img.complete) setTimeout(go, 150); else img.onload = img.onerror = go;
    }
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b || !el.contains(b)) return;
      const d = b.dataset;
      if ('print' in d) return print();
      if ('again' in d) return load();
      if (d.day) S.day = +d.day; else if (d.view) { S.view = d.view; S.q = ''; } else if (d.sec && d.sec !== S.section) { S.section = d.sec; S.q = ''; } else return;
      if (o.change) o.change({ section: S.section, view: S.view, day: S.day });
      paint();
      if (d.sec) load();
    };
    el.oninput = e => { if (e.target.matches('[data-q]')) { S.q = e.target.value; body(); } };
    paint(); load();
    return { show: p => { const sec = S.section; Object.assign(S, p, { q: '' }); paint(); if (S.section !== sec) load(); }, paint: body };
  }

  window.CCPC_DAY = { mount, model, table, PRINT, DAYS };
})();
