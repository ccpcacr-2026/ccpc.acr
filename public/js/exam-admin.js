/* Exam admin pages inside Marks Entry — loaded on demand by marks-entry.js.
 *
 *   Progress : classes down, subjects across, each cell the share of marks typed so far.
 *              Tap a cell to see who owns it, open the sheet, or send the teacher a reminder.
 *   Exams    : every exam with a plain-words checklist ("is it ready?"), and a one-screen
 *              "New exam" form. The term / exam pattern / exam records are found or made for you.
 *
 * It borrows the theme colours (--mk-*) and the base classes (mk-btn, mk-chip ...) from marks-entry.js.
 * The bridge it is opened with:
 *   api(action, payload)  toast(text, 'error')  tabs(active) -> html  applyLook()
 *   goto(tab)  openSheet({exam_id, subject_id, class, section})  legacy(tabId) -> open the old Exams page on a tab
 */
(function () {
  'use strict';
  if (window.CCPC_EXAMADMIN) return;

  const STYLES = `
.ea-sec{margin:0 0 22px}
.ea-sec>h3{font-size:12px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:var(--mk-muted);margin:0 0 8px}
.ea-mx-w{overflow:auto;border:1px solid var(--mk-bd);border-radius:14px;max-height:calc(100vh - 330px);background:var(--mk-row)}
.ea-mx{border-collapse:separate;border-spacing:0;font-size:12px;min-width:100%}
.ea-mx th{position:sticky;top:0;z-index:2;background:var(--mk-head);color:var(--mk-head-t);padding:8px 8px;font-weight:900;white-space:nowrap;font-size:11px}
.ea-mx th.c{left:0;z-index:3;text-align:left;min-width:110px}
.ea-mx td{padding:3px;border-bottom:1px solid var(--mk-bd);text-align:center}
.ea-mx td.c{position:sticky;left:0;background:var(--mk-row);font-weight:900;text-align:left;padding:6px 10px;white-space:nowrap;border-right:1px solid var(--mk-bd)}
.ea-cell{display:block;width:100%;min-width:46px;border:0;border-radius:8px;padding:7px 4px;font:inherit;font-weight:900;font-size:12px;cursor:pointer;background:var(--mk-stripe);color:var(--mk-muted)}
.ea-cell.ok{background:var(--mk-ok);color:var(--mk-ok-t)}.ea-cell.mid{background:var(--mk-low);color:var(--mk-low-t)}
.ea-cell.sel{outline:3px solid var(--mk-focus)}
.ea-na{color:var(--mk-bd);font-weight:700}
.ea-mob{display:none}
.ea-mcard{border:1px solid var(--mk-bd);background:var(--mk-row);border-radius:16px;padding:12px;margin-bottom:10px}
.ea-mcard>b{display:flex;justify-content:space-between;font-size:15px;font-weight:900;margin-bottom:8px}
.ea-mcard .w{display:flex;flex-wrap:wrap;gap:6px}
.ea-mcard .ea-cell{width:auto;display:inline-block;padding:8px 10px;min-height:38px}
@media(max-width:760px){.ea-desk{display:none}.ea-mob{display:block}}
.ea-det{border:2px solid var(--mk-focus);background:var(--mk-row);border-radius:16px;padding:14px;margin-top:14px}
.ea-det h4{margin:0 0 2px;font-size:16px;font-weight:900}
.ea-det .s{font-size:12px;font-weight:700;color:var(--mk-muted);margin-bottom:10px}
.ea-sr{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--mk-bd);font-size:13px;font-weight:700}
.ea-sr b{min-width:70px;font-weight:900}.ea-sr span{flex:1;min-width:150px;color:var(--mk-muted)}
.ea-ex{border:1px solid var(--mk-bd);background:var(--mk-row);border-radius:18px;padding:14px;margin-bottom:12px}
.ea-ex .t{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.ea-ex .t h4{margin:0;font-size:17px;font-weight:900}
.ea-ex .t small{color:var(--mk-muted);font-weight:700;font-size:12px}
.ea-badge{border-radius:999px;padding:4px 11px;font-size:11px;font-weight:900;letter-spacing:.03em}
.ea-badge.ok{background:var(--mk-ok);color:var(--mk-ok-t)}.ea-badge.warn{background:var(--mk-low);color:var(--mk-low-t)}.ea-badge.fail{background:var(--mk-bad);color:var(--mk-bad-t)}
.ea-ck{list-style:none;margin:10px 0 0;padding:0}
.ea-ck li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:7px 0;border-top:1px solid var(--mk-bd);font-size:13px;font-weight:700}
.ea-ck li i{font-style:normal;width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:900;font-size:12px;flex:none}
.ea-ck li.ok i{background:var(--mk-ok);color:var(--mk-ok-t)}.ea-ck li.warn i{background:var(--mk-low);color:var(--mk-low-t)}.ea-ck li.fail i{background:var(--mk-bad);color:var(--mk-bad-t)}
.ea-ck li span{flex:1;min-width:200px}
.ea-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.ea-w{max-width:880px}
.ea-w .ea-sec{border:1px solid var(--mk-bd);background:var(--mk-row);border-radius:18px;padding:14px 16px}
.ea-w label.l{display:block;font-size:12px;font-weight:900;margin:0 0 6px}
.ea-in{border:1px solid var(--mk-bd);background:var(--mk-in);color:var(--mk-in-t);border-radius:12px;padding:10px 12px;font:inherit;font-weight:800;min-height:44px;width:100%;max-width:420px}
.ea-row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}
.ea-lv{margin:0 0 10px}
.ea-lv>div{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12px;font-weight:900;color:var(--mk-muted)}
.ea-lv .mk-chip small{opacity:.75;font-weight:700}
.ea-help{font-size:12px;font-weight:700;color:var(--mk-muted);margin:6px 0 0}
.ea-sum{background:var(--mk-stripe);border-radius:14px;padding:12px 14px;font-weight:800;font-size:13px;margin:0 0 12px}
.ea-rad{display:flex;flex-wrap:wrap;gap:10px}
.ea-rad label{display:flex;align-items:center;gap:8px;border:2px solid var(--mk-bd);border-radius:14px;padding:10px 14px;font-weight:800;font-size:13px;cursor:pointer;min-height:48px}
.ea-rad label.on{border-color:var(--mk-focus)}
.ea-rad input{width:18px;height:18px}
`;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let A = null, cssDone = false, wantGroup = '';

  function injectCss() {
    if (cssDone) return;
    const st = document.createElement('style');
    st.id = 'eaCss'; st.textContent = STYLES;
    document.head.appendChild(st);
    cssDone = true;
  }
  const shell = inner => `<div class="mk-root">${A.B.tabs(A.tab)}${inner}</div>`;
  function paint(html) { A.host.innerHTML = shell(html); A.B.applyLook(); }
  const wait = text => paint(`<p class="mk-empty">${esc(text)}</p>`);

  async function open(host, bridge, tab) {
    injectCss();
    A = { host, B: bridge, tab: tab || 'progress', prog: null, group: '', sel: null, ready: null, wiz: null, info: null };
    bind(host);
    if (A.tab === 'exams') return loadExams();
    return loadProgress();
  }

  // ── Progress ──────────────────────────────────────────────────────────
  async function loadProgress() {
    A.tab = 'progress';
    wait('Counting the marks that are in…');
    try {
      const res = await A.B.api('get_my_marks_sheets', {});
      if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not load.');
      A.prog = res.exams || [];
      renderProgress();
    } catch (e) { paint(`<p class="mk-note">${esc(e.message)}</p><button class="mk-btn" data-x="reprog">Try again</button>`); }
  }
  const keyOf = ex => ex.exam_name + '|' + ex.term;
  function groupList() {
    const m = new Map();
    (A.prog || []).forEach(ex => { const k = keyOf(ex); if (!m.has(k)) m.set(k, { key: k, name: ex.exam_name, year: ex.year, maxId: 0 }); m.get(k).maxId = Math.max(m.get(k).maxId, Number(ex.exam_id) || 0); });
    return [...m.values()].sort((a, b) => b.maxId - a.maxId);
  }
  function cellStat(sub) {
    let got = 0, want = 0;
    sub.sections.forEach(sec => sub.parts.forEach(p => { got += sec.entered[p.id] || 0; want += sec.total; }));
    return { got, want, pct: want ? Math.round(got * 100 / want) : 0 };
  }
  function secDone(sub, sec) { return sub.parts.every(p => (sec.entered[p.id] || 0) >= sec.total && sec.total > 0); }
  const cls = pct => pct >= 100 ? 'ok' : pct > 0 ? 'mid' : '';

  function renderProgress() {
    const groups = groupList();
    if (!groups.length) return paint('<p class="mk-empty">No exam has a part open for entry yet. Open the Exams tab and create one.</p>');
    if (wantGroup) { const m = groups.find(g => g.name === wantGroup); if (m) A.group = m.key; wantGroup = ''; }
    if (!A.group || !groups.some(g => g.key === A.group)) A.group = groups[0].key;
    const exams = A.prog.filter(ex => keyOf(ex) === A.group)
      .sort((a, b) => String(a.class_label).localeCompare(String(b.class_label), undefined, { numeric: true }));
    const count = new Map();
    exams.forEach(ex => ex.subjects.forEach(s => count.set(s.name, (count.get(s.name) || 0) + 1)));
    const subjects = [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || a.localeCompare(b));
    let sheets = 0, done = 0, mid = 0, got = 0, want = 0;
    exams.forEach(ex => ex.subjects.forEach(sub => sub.sections.forEach(sec => {
      sheets++;
      let g = 0; sub.parts.forEach(p => { g += sec.entered[p.id] || 0; });
      const w = sec.total * sub.parts.length; got += g; want += w;
      if (secDone(sub, sec)) done++; else if (g) mid++;
    })));
    const all = want ? Math.round(got * 100 / want) : 0;
    const cell = (ex, sub) => {
      if (!sub) return '<span class="ea-na">–</span>';
      const st = cellStat(sub), sel = A.sel && A.sel.exam_id === ex.exam_id && A.sel.subject_id === sub.subject_id;
      return `<button class="ea-cell ${cls(st.pct)} ${sel ? 'sel' : ''}" data-x="cell" data-ex="${ex.exam_id}" data-sub="${sub.subject_id}" title="${esc(sub.name)} · ${st.got} of ${st.want}">${st.pct}%</button>`;
    };
    const desk = `<div class="ea-desk"><div class="ea-mx-w"><table class="ea-mx"><thead><tr><th class="c">Class</th>${subjects.map(s => `<th>${esc(s)}</th>`).join('')}</tr></thead><tbody>
      ${exams.map(ex => `<tr><td class="c">${esc(ex.class_label)}${ex.locked ? ' 🔒' : ''}</td>${subjects.map(s => `<td>${cell(ex, ex.subjects.find(x => x.name === s))}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>`;
    const mob = `<div class="ea-mob">${exams.map(ex => {
      let g = 0, w = 0; ex.subjects.forEach(sub => { const st = cellStat(sub); g += st.got; w += st.want; });
      return `<div class="ea-mcard"><b><span>${esc(ex.class_label)}</span><span>${w ? Math.round(g * 100 / w) : 0}%</span></b><div class="w">${ex.subjects.map(sub => {
        const st = cellStat(sub), sel = A.sel && A.sel.exam_id === ex.exam_id && A.sel.subject_id === sub.subject_id;
        return `<button class="ea-cell ${cls(st.pct)} ${sel ? 'sel' : ''}" data-x="cell" data-ex="${ex.exam_id}" data-sub="${sub.subject_id}">${esc(sub.name)} ${st.pct}%</button>`;
      }).join('')}</div></div>`;
    }).join('')}</div>`;
    paint(`<div class="mk-h"><div><h2>Entry progress</h2><div class="mk-sub">Share of marks typed, per class and subject</div></div><span class="mk-sp"></span>
        <button class="mk-btn" data-x="reprog">↻ Refresh</button>
        <button class="mk-btn pri" data-x="remindall" ${sheets - done ? '' : 'disabled'}>🔔 Remind everyone who is behind</button></div>
      <div class="mk-chips">${groups.map(g => `<button class="mk-chip ${g.key === A.group ? 'on' : ''}" data-x="group" data-v="${esc(g.key)}">${esc(g.name)}${g.year && !String(g.name).includes(g.year) ? ' ' + esc(g.year) : ''}</button>`).join('')}</div>
      <div class="mk-sum"><span class="mk-pill ${all >= 100 ? 'ok' : 'mid'}">${all}% of all marks are in</span><span class="mk-pill ok">${done} sheets done</span><span class="mk-pill mid">${mid} in progress</span><span class="mk-pill">${sheets - done - mid} not started</span></div>
      ${desk}${mob}<div id="eaDet"></div>`);
    if (A.sel) showDetail(A.sel.exam_id, A.sel.subject_id, true);
  }

  async function showDetail(examId, subjectId, keep) {
    const ex = (A.prog || []).find(e => String(e.exam_id) === String(examId));
    const sub = ex && ex.subjects.find(s => String(s.subject_id) === String(subjectId));
    const box = A.host.querySelector('#eaDet');
    if (!ex || !sub || !box) return;
    A.sel = { exam_id: ex.exam_id, subject_id: sub.subject_id };
    if (!keep) {
      A.host.querySelectorAll('.ea-cell.sel').forEach(b => b.classList.remove('sel'));
      A.host.querySelectorAll(`.ea-cell[data-ex="${ex.exam_id}"][data-sub="${sub.subject_id}"]`).forEach(b => b.classList.add('sel'));
    }
    const rows = sub.sections.map(sec => {
      const bits = sub.parts.map(p => `${esc(p.name)} ${sec.entered[p.id] || 0}/${sec.total}`).join(' · ');
      return `<div class="ea-sr"><b>${esc(sec.class)}${sec.section ? ' - ' + esc(sec.section) : ''}</b><span>${bits}${secDone(sub, sec) ? ' ✓' : ''}</span>
        <button class="mk-btn" data-x="sheet" data-ex="${ex.exam_id}" data-sub="${sub.subject_id}" data-cls="${esc(sec.class)}" data-sec="${esc(sec.section)}">Open sheet</button></div>`;
    }).join('');
    box.innerHTML = `<div class="ea-det"><h4>${esc(sub.name)} · ${esc(ex.class_label)}</h4><div class="s">${esc(ex.exam_name)} · <span id="eaOwn">looking up who enters these marks…</span></div>${rows}
      <div class="ea-act"><button class="mk-btn pri" data-x="remind1" data-ex="${ex.exam_id}" data-sub="${sub.subject_id}">🔔 Remind the teacher</button><button class="mk-btn" data-x="closedet">Close</button></div></div>`;
    A.B.applyLook();
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const r = await A.B.api('get_entry_owners', { exam_id: ex.exam_id, subject_id: sub.subject_id });
      const own = A.host.querySelector('#eaOwn');
      if (own && r && r.result === 'success') own.textContent = r.teachers.length ? 'Teacher: ' + r.teachers.map(t => t.name || t.short).join(', ') : 'nobody is assigned yet (add one under Marks Entry Teachers)';
    } catch (e) { /* the sheet list is enough */ }
  }

  async function remind(items, label) {
    if (!items.length) return A.B.toast('Nothing to remind about.', 'error');
    if (!window.confirm(`Send a reminder to the teachers of ${label}?`)) return;
    try {
      const r = await A.B.api('nudge_marks_teachers', { items });
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not send.');
      A.B.toast(`Reminder sent to ${r.teachers} teacher${r.teachers === 1 ? '' : 's'}${r.no_owner ? ` · ${r.no_owner} sheet${r.no_owner === 1 ? ' has' : 's have'} nobody assigned` : ''}.`, 'success');
    } catch (e) { A.B.toast(e.message || 'Could not send.', 'error'); }
  }
  function behindItems() {
    const out = [];
    (A.prog || []).filter(ex => keyOf(ex) === A.group && !ex.locked).forEach(ex => ex.subjects.forEach(sub => {
      if (sub.sections.some(sec => !secDone(sub, sec))) out.push({ exam_id: ex.exam_id, subject_id: sub.subject_id });
    }));
    return out;
  }

  // ── Exams: checklist and the one-screen "New exam" ────────────────────
  async function loadExams() {
    A.tab = 'exams'; A.wiz = null;
    wait('Checking every exam…');
    try {
      const res = await A.B.api('get_exam_readiness', {});
      if (!res || res.result !== 'success') throw new Error((res && res.message) || 'Could not load.');
      A.ready = res.groups || [];
      renderExams();
    } catch (e) { paint(`<p class="mk-note">${esc(e.message)}</p><button class="mk-btn" data-x="reexams">Try again</button>`); }
  }
  const ICON = { ok: '✓', warn: '!', fail: '✕' };
  const FIXLABEL = { subjects: 'Fix in Subject Setup', teachers: 'Assign teachers', classes: 'Check classes', open: 'Open entry now', unlock: 'Unlock' };
  function renderExams() {
    const list = A.ready || [];
    paint(`<div class="mk-h"><div><h2>Exams</h2><div class="mk-sub">Is each exam ready for marks?</div></div><span class="mk-sp"></span>
        <button class="mk-btn" data-x="reexams">↻ Refresh</button>
        <button class="mk-btn pri" data-x="new">＋ New exam</button></div>
      ${list.map((g, i) => `<div class="ea-ex"><div class="t"><h4>${esc(g.name)}</h4><small>${esc(g.term)}${g.year ? ' · ' + esc(g.year) : ''} · ${esc(g.parts || 'no parts')} · ${g.classes} class${g.classes === 1 ? '' : 'es'}</small><span class="mk-sp"></span>
          <span class="ea-badge ${g.status}">${g.status === 'ok' ? 'Ready' : g.status === 'warn' ? 'Check these' : 'Needs fixing'}</span></div>
        <ul class="ea-ck">${g.checks.map(c => `<li class="${c.level}"><i>${ICON[c.level]}</i><span>${esc(c.text)}</span>${c.fix ? `<button class="mk-btn" data-x="fix" data-g="${i}" data-f="${c.fix}">${FIXLABEL[c.fix] || 'Fix'}</button>` : ''}</li>`).join('')}</ul>
        <div class="ea-act"><button class="mk-btn" data-x="toprog" data-g="${i}">See progress ›</button>
          <button class="mk-btn" data-x="closeentry" data-g="${i}">Close entry</button>
          <button class="mk-btn" data-x="openentry" data-g="${i}">Open entry</button></div></div>`).join('') || '<p class="mk-empty">No exams yet. Press “New exam”.</p>'}`);
  }

  async function loadWizard() {
    wait('Getting ready…');
    try {
      if (!A.info) {
        const r = await A.B.api('get_exam_wizard_info', {});
        if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not load.');
        A.info = r;
      }
      A.wiz = { name: '', year: A.info.year, term: '', parts: new Set(), classes: new Set(), entry: 'now' };
      renderWizard();
    } catch (e) { paint(`<p class="mk-note">${esc(e.message)}</p><button class="mk-btn" data-x="reexams">Back</button>`); }
  }
  // the exam period a name most likely belongs to
  function guessTerm(name) {
    const t = String(name || '').toLowerCase();
    const terms = A.info.terms.filter(x => String(x.academic_year) === String(A.wiz.year));
    const find = re => terms.find(x => re.test(String(x.name).toLowerCase()));
    const half = () => (find(/half/) ? String(find(/half/).id) : 'new:Half Yearly');
    const annual = () => (find(/annual/) ? String(find(/annual/).id) : 'new:Annual');
    if (/half/.test(t) || /ct-?\s?1\b|class test 1\b/.test(t)) return half();
    if (/annual|final|yearly|ct-?\s?2\b|class test 2\b/.test(t)) return annual();
    return terms[0] ? String(terms[0].id) : half();
  }
  function termOptions() {
    const y = A.wiz.year;
    const has = re => A.info.terms.some(t => re.test(String(t.name).toLowerCase()) && String(t.academic_year) === String(y));
    const sel = v => (String(v) === String(A.wiz.term) ? ' selected' : '');
    const opts = A.info.terms.map(t => `<option value="${t.id}"${sel(t.id)}>${esc(t.name)}</option>`);
    if (!has(/half/)) opts.push(`<option value="new:Half Yearly"${sel('new:Half Yearly')}>New — Half Yearly Exam ${esc(y)}</option>`);
    if (!has(/annual/)) opts.push(`<option value="new:Annual"${sel('new:Annual')}>New — Annual Exam ${esc(y)}</option>`);
    return opts.join('');
  }
  function renderWizard() {
    const w = A.wiz, info = A.info;
    const levels = ['School', 'College', 'Honours'].map(lv => ({ lv, items: info.classes.filter(c => c.level === lv) })).filter(x => x.items.length);
    const chosen = info.classes.filter(c => w.classes.has(c.id));
    const kids = chosen.reduce((n, c) => n + c.students, 0);
    const partNames = info.parts.filter(p => w.parts.has(p.id)).map(p => p.name);
    const ok = w.name.trim() && w.term && w.parts.size && w.classes.size;
    const chipsName = ['CT-1', 'CT-2', 'Half Yearly', 'Annual', 'Model Test'];
    paint(`<div class="ea-w"><div class="mk-h"><div><h2>New exam</h2><div class="mk-sub">One screen — nothing else to set up first</div></div><span class="mk-sp"></span><button class="mk-btn" data-x="reexams">‹ Back to exams</button></div>
      ${info.previous.length ? `<div class="ea-sec"><h3>Start from an earlier exam (optional)</h3><select class="ea-in" data-x="like"><option value="">— start empty —</option>${info.previous.map((p, i) => {
        const t = info.terms.find(x => x.id === p.term_id);
        return `<option value="${i}">${esc(p.name || (t && t.name) || 'Exam')} · ${p.pattern_ids.length} classes</option>`; }).join('')}</select>
        <p class="ea-help">Copies its classes and the things it marks. You still give the new exam its own name.</p></div>` : ''}
      <div class="ea-sec"><h3>1 · What is it called?</h3>
        <div class="mk-chips">${chipsName.map(n => `<button class="mk-chip" data-x="nm" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>
        <div class="ea-row"><div style="flex:1;min-width:240px"><label class="l">Name</label><input class="ea-in" data-x="name" value="${esc(w.name)}" placeholder="e.g. CT-1 ${esc(w.year)}"></div>
          <div><label class="l">Year</label><input class="ea-in" data-x="year" value="${esc(w.year)}" style="width:110px"></div></div>
        <div style="margin-top:12px"><label class="l">It is part of</label><select class="ea-in" data-x="term"><option value="">— pick one —</option>${termOptions()}</select>
        <p class="ea-help">The exam period its marks belong to. A class test usually sits inside the half-yearly or annual period.</p></div></div>
      <div class="ea-sec"><h3>2 · Which classes sit it?</h3>
        ${levels.map(l => `<div class="ea-lv"><div>${l.lv} <button class="mk-chip" data-x="lv" data-l="${l.lv}" data-on="1">All</button><button class="mk-chip" data-x="lv" data-l="${l.lv}" data-on="0">None</button></div>
          <div class="mk-chips">${l.items.map(c => `<button class="mk-chip ${w.classes.has(c.id) ? 'on' : ''}" data-x="cls" data-id="${c.id}">${esc(c.label)} <small>${c.students}</small></button>`).join('')}</div></div>`).join('')}</div>
      <div class="ea-sec"><h3>3 · What is marked?</h3>
        <div class="mk-chips">${info.parts.map(p => `<button class="mk-chip ${w.parts.has(p.id) ? 'on' : ''}" data-x="part" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>
        <p class="ea-help">Full marks and pass marks come from Subject Setup. The checklist will tell you if something is missing there.</p></div>
      <div class="ea-sec"><h3>4 · When can teachers type marks?</h3>
        <div class="ea-rad"><label class="${w.entry === 'now' ? 'on' : ''}"><input type="radio" name="eaEntry" data-x="entry" value="now" ${w.entry === 'now' ? 'checked' : ''}> Right away</label>
          <label class="${w.entry === 'later' ? 'on' : ''}"><input type="radio" name="eaEntry" data-x="entry" value="later" ${w.entry === 'later' ? 'checked' : ''}> Keep it closed until I open it</label></div></div>
      <div class="ea-sum">${w.classes.size ? `${w.classes.size} class${w.classes.size === 1 ? '' : 'es'} · ${kids} students` : 'No class picked yet'}${partNames.length ? ' · marks: ' + esc(partNames.join(' + ')) : ''}</div>
      <div class="ea-act"><button class="mk-btn pri" data-x="create" ${ok ? '' : 'disabled'}>Create exam</button><button class="mk-btn" data-x="reexams">Cancel</button></div></div>`);
  }
  function refreshWizardBits() {
    // a light redraw that keeps the typing focus: only the button state and summary change while typing
    const w = A.wiz, btn = A.host.querySelector('[data-x="create"]');
    if (btn) btn.disabled = !(w.name.trim() && w.term && w.parts.size && w.classes.size);
  }
  async function create() {
    const w = A.wiz;
    const body = { name: w.name.trim(), pattern_ids: [...w.classes], part_ids: [...w.parts], entry: w.entry };
    if (/^new:/.test(w.term)) {
      const kind = w.term.slice(4);
      body.new_term = { name: `${kind} Exam ${w.year}`, term_type: kind, academic_year: String(w.year) };
    } else body.term_id = Number(w.term);
    const btn = A.host.querySelector('[data-x="create"]'); if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
    try {
      const r = await A.B.api('create_exam_easy', body);
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not create the exam.');
      A.info = null; // the lists changed
      A.B.toast(`Created for ${r.created} class${r.created === 1 ? '' : 'es'}${r.skipped ? ` · ${r.skipped} already had it` : ''}. Check the list below.`, 'success');
      return loadExams();
    } catch (e) { A.B.toast(e.message || 'Could not create the exam.', 'error'); if (btn) { btn.disabled = false; btn.textContent = 'Create exam'; } }
  }

  async function setEntry(g, open) {
    const grp = A.ready[Number(g)]; if (!grp) return;
    if (!open && !window.confirm(`Close marks entry for ${grp.name}? Teachers will not be able to type until you open it again.`)) return;
    try {
      const r = await A.B.api('save_exam_open_parts', { ids: grp.exam_ids, open_parts: open ? null : [] });
      if (!r || r.result !== 'success') throw new Error((r && r.message) || 'Could not change it.');
      A.B.toast(open ? 'Marks entry is open.' : 'Marks entry is closed.', 'success');
      loadExams();
    } catch (e) { A.B.toast(e.message || 'Could not change it.', 'error'); }
  }

  // ── clicks ────────────────────────────────────────────────────────────
  function bind(host) {
    if (host._ea) return; host._ea = true;
    host.addEventListener('click', async e => {
      const b = e.target.closest('[data-x]'); if (!b || !A) return;
      const x = b.dataset.x;
      if (x === 'reprog') return loadProgress();
      if (x === 'reexams') return loadExams();
      if (x === 'group') { A.group = b.dataset.v; A.sel = null; return renderProgress(); }
      if (x === 'cell') return showDetail(b.dataset.ex, b.dataset.sub);
      if (x === 'closedet') { A.sel = null; const d = A.host.querySelector('#eaDet'); if (d) d.innerHTML = ''; A.host.querySelectorAll('.ea-cell.sel').forEach(c => c.classList.remove('sel')); return; }
      if (x === 'sheet') return A.B.openSheet({ exam_id: b.dataset.ex, subject_id: b.dataset.sub, class: b.dataset.cls, section: b.dataset.sec });
      if (x === 'remind1') return remind([{ exam_id: Number(b.dataset.ex), subject_id: Number(b.dataset.sub) }], 'this subject');
      if (x === 'remindall') { const items = behindItems(); return remind(items, `${items.length} unfinished subject${items.length === 1 ? '' : 's'}`); }
      if (x === 'new') return loadWizard();
      if (x === 'toprog') { const g = A.ready[Number(b.dataset.g)]; wantGroup = (g && g.name) || ''; return A.B.goto('progress'); }
      if (x === 'closeentry') return setEntry(b.dataset.g, false);
      if (x === 'openentry') return setEntry(b.dataset.g, true);
      if (x === 'fix') {
        const g = A.ready[Number(b.dataset.g)], f = b.dataset.f;
        if (f === 'open') return setEntry(b.dataset.g, true);
        if (f === 'unlock') {
          const res = await Promise.all(g.exam_ids.map(id => A.B.api('lock_exam', { id, locked: false })));
          A.B.toast(res.every(r => r && r.result === 'success') ? 'Unlocked.' : 'Some could not be unlocked.', 'success'); return loadExams();
        }
        if (A.B.legacy) return A.B.legacy(f === 'teachers' ? 'ex-teachers' : 'ex-subjects');
        return A.B.toast('Open Exams in the menu and use Subject Setup / Marks Entry Teachers.', 'success');
      }
      // wizard
      const w = A.wiz; if (!w) return;
      if (x === 'nm') { w.name = b.dataset.v + ' ' + w.year; w.term = guessTerm(w.name); return renderWizard(); }
      if (x === 'cls') { const id = Number(b.dataset.id); if (w.classes.has(id)) w.classes.delete(id); else w.classes.add(id); return renderWizard(); }
      if (x === 'part') { const id = Number(b.dataset.id); if (w.parts.has(id)) w.parts.delete(id); else w.parts.add(id); return renderWizard(); }
      if (x === 'lv') { A.info.classes.filter(c => c.level === b.dataset.l).forEach(c => { if (b.dataset.on === '1') w.classes.add(c.id); else w.classes.delete(c.id); }); return renderWizard(); }
      if (x === 'create') return create();
    });
    host.addEventListener('input', e => {
      if (!A || !A.wiz) return;
      const x = e.target.dataset.x, w = A.wiz;
      if (x === 'name') { w.name = e.target.value; if (!w.term) { w.term = guessTerm(w.name); const sel = A.host.querySelector('select[data-x="term"]'); if (sel) sel.value = w.term; } refreshWizardBits(); }
      if (x === 'year') { w.year = e.target.value.trim(); }
    });
    host.addEventListener('change', e => {
      if (!A || !A.wiz) return;
      const x = e.target.dataset.x, w = A.wiz;
      if (x === 'term') { w.term = e.target.value; refreshWizardBits(); }
      if (x === 'year') { renderWizard(); }
      if (x === 'entry') { w.entry = e.target.value; renderWizard(); }
      if (x === 'like') {
        const p = A.info.previous[Number(e.target.value)];
        if (!p) return;
        const ep = A.info.exam_patterns.find(q => q.id === p.exam_pattern_id);
        w.classes = new Set(p.pattern_ids.map(Number));
        w.parts = new Set(((ep && ep.active_component_type_ids) || []).map(Number));
        w.term = String(p.term_id);
        renderWizard();
      }
    });
  }

  window.CCPC_EXAMADMIN = { open };
})();
