// Question sets sent to the Exam Committee. Used in two places: Question Bank > Papers, and Exam Committee > Question
// papers. Only the sender and the committee can open one (app/api/written-bank decides). Needs qz-written-paper.js.
// A desktop shows the opened paper beside the list (desk*); a phone shows short rows and opens a sheet (phone*).
(function () {
  'use strict';
  const QZ = window.QZ, W = window.WRITTEN, V = QZ.written, esc = QZ.esc, many = V.many;
  const S = { root: null, box: 'sent', committee: false, embedded: false, search: '', page: 0, rows: [], total: 0, open: null, answers: false, phone: false, token: 0 };
  const PASS_HINT = 'The committee must type it to open the paper. Give it to them yourself; it is not in the notice.';
  const alive = () => !!(S.root && S.root.isConnected);
  const when = v => QZ.fmtDateTime(v);

  function mount(host, opt) {
    QZ.injectStyle(); V.style();
    Object.assign(S, { embedded: !!(opt && opt.committee), box: opt && opt.committee ? 'committee' : S.box, search: '', page: 0, rows: [], open: null, phone: V.narrow() || !!(opt && opt.committee) });
    S.root = document.createElement('div');
    S.root.className = `wq ${S.phone ? 'wq-phone' : 'wq-desk'} qz-page`;
    if (S.embedded) S.root.style.paddingTop = '0';
    host.innerHTML = '';
    host.appendChild(S.root);
    S.root.innerHTML = S.phone ? phonePage() : deskPage();
    if (!S.embedded) V.bindKinds(S.root, host);
    const search = QZ.debounce(v => { S.search = v; S.page = 0; load(); }, 300);
    S.root.addEventListener('input', e => { if (e.target.hasAttribute('data-search')) search(e.target.value.trim()); });
    S.root.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) act(b); });
    load();
  }
  const head = '<input type="search" class="qz-input" data-search placeholder="Search name, class, subject or teacher…" aria-label="Search papers">';
  const deskPage = () => `${V.kinds('papers')}<header class="wq-top"><div><h2 class="qz-font">Question papers</h2><p>Sets sent to the exam committee. Other teachers cannot open them.</p></div></header>
    <div class="qz-tabs" data-tabs></div><div class="wq-cols wq-papers"><div class="wq-main">${head}<div data-list class="wq-list"></div><div data-pager class="wq-pager"></div></div><aside class="wq-main" data-view></aside></div>`;
  const phonePage = () => `${S.embedded ? '<p class="wq-quiet" style="margin-bottom:8px">Sets that teachers sent to the committee. Other teachers cannot open them.</p>' : V.kinds('papers')}<div class="wq-tabs-phone" data-tabs></div><div style="margin:8px 0">${head}</div><div data-list class="wq-list"></div><div data-pager class="wq-pager"></div>`;

  async function load() {
    if (!alive()) return;
    const token = ++S.token, list = S.root.querySelector('[data-list]');
    if (!S.rows.length) list.innerHTML = '<div class="wq-wait"><span class="qz-spin"></span></div>';
    try {
      const r = await V.api('list_papers', { box: S.box, search: S.search, page: S.page });
      if (token !== S.token || !alive()) return;
      // a committee member starts on what was sent to them
      if (r.committee && !S.committee && !S.embedded && S.box === 'sent' && !r.total && !S.search) { S.committee = true; S.box = 'committee'; load(); return; }
      Object.assign(S, { rows: r.papers, total: r.total, committee: r.committee, box: r.box });
      draw();
    } catch (err) { if (token === S.token && alive()) list.innerHTML = `<div class="wq-error" role="alert">${esc(err.message)} <button type="button" class="wq-link" data-do="retry">Try again</button></div>`; }
  }
  const lock = p => (p.locked ? '<span class="qz-chip bg-indigo-50 text-indigo-700">Password</span> ' : '');
  const state = p => lock(p) + (p.mine ? (p.withdrawn ? '<span class="qz-chip bg-red-50 text-red-700">Taken back</span>' : (p.seen_by || []).length ? `<span class="qz-chip bg-emerald-50 text-emerald-700">Opened by ${p.seen_by.length}</span>` : '<span class="qz-chip bg-slate-100 text-slate-600">Not opened yet</span>') : p.seen ? '' : '<span class="qz-chip bg-amber-100 text-amber-800">New</span>');
  const facts = p => [p.kind === 'mcq' ? 'MCQ' : 'Written', [p.class_name, p.subject].filter(Boolean).join(' '), many(p.question_count, 'question'), many(Number(p.marks), 'mark')].filter(Boolean).join(' · ');
  const row = p => `<button type="button" class="wq-row wq-paper-row ${S.open && S.open.id === p.id ? 'on' : ''}" data-do="open" data-id="${p.id}"><span class="wq-row-main"><span class="wq-row-text qz-font">${esc(p.name)}</span><small>${esc(facts(p))}</small><small>${esc([p.mine ? '' : p.created_by_name, when(p.sent_at)].filter(Boolean).join(' · '))}</small></span><span class="wq-paper-state">${state(p)}</span></button>`;
  function draw() {
    const tabs = S.root.querySelector('[data-tabs]');
    tabs.innerHTML = S.committee && !S.embedded && !QZ.readOnly() ? [['committee', 'For the committee'], ['sent', 'Sent by me']].map(([k, l]) => `<button type="button" class="qz-tab ${S.box === k ? 'on' : 'bg-white border border-slate-200'}" aria-pressed="${S.box === k}" data-do="box" data-v="${k}">${l}</button>`).join('') : '';
    S.root.querySelector('[data-list]').innerHTML = S.rows.length ? S.rows.map(row).join('') : `<div class="wq-empty"><p class="qz-font">${S.search ? 'Nothing matches' : S.box === 'committee' ? 'No papers sent yet' : 'You have not sent a paper yet'}</p><small>${S.search ? 'Try another word.' : S.box === 'committee' ? 'When a teacher sends a question set, it is listed here.' : 'Add creative or short questions to a paper, or open an MCQ set, then press the exam committee button.'}</small></div>`;
    const pages = Math.ceil(S.total / 30);
    S.root.querySelector('[data-pager]').innerHTML = pages > 1 ? `<button type="button" class="qz-btn qz-btn-plain" data-do="page" data-v="-1" ${S.page ? '' : 'disabled'}>‹ Newer</button><span>Page ${S.page + 1} of ${pages}</span><button type="button" class="qz-btn qz-btn-plain" data-do="page" data-v="1" ${S.page < pages - 1 ? '' : 'disabled'}>Older ›</button>` : '';
    drawOpen();
    QZ.icons();
  }

  function paperHtml() {
    const p = S.open, item = (q, i) => `<div class="wq-card"><p class="wq-quiet">${i + 1}. ${esc([q.chapter, q.topic, q.section].filter(Boolean).join(' › '))}</p>${p.kind === 'mcq' ? W.bothOf(q.alt ? { ...q, twin: { ...q, ...q.alt, correct: q.correct } } : q).map(x => QZ.questionBody(S.answers ? x : { ...x, correct: [], explanation: '' })).join('<hr style="margin:10px 0">') : V.pairBody(q, { answers: S.answers })}</div>`;
    const checks = p.pattern ? W.checkPaper(p.questions, p.pattern) : [];
    return `<div class="wq-box"><h3 class="qz-font" style="font-size:20px;font-weight:800">${esc(p.name)}</h3><p class="wq-quiet">${esc(facts(p))}</p><p class="wq-quiet">${p.mine ? 'Sent' : `From ${esc(p.created_by_name)}`}, ${esc(when(p.sent_at))}</p>${p.mine && p.locked ? '<p class="wq-quiet">The committee needs your password to open it.</p>' : ''}${p.note ? `<p style="white-space:pre-wrap;margin-top:6px">${esc(p.note)}</p>` : ''}
        ${p.mine && (p.seen_by || []).length ? `<p class="wq-quiet" style="margin-top:6px">Opened by ${p.seen_by.map(s => `${esc(s.name)} (${esc(when(s.at))})`).join(', ')}</p>` : ''}
        ${p.pattern ? `<div class="wq-checks"><p class="wq-quiet">${esc(p.pattern.stage)} ${esc(p.pattern.name)}: ${esc(QZ.writtenPaper.patternLine(p.pattern))}</p>${checks.map(c => `<p class="${c.ok ? 'yes' : 'no'}"><b>${c.ok ? '✓' : '!'}</b><span>${esc(c.text)}</span></p>`).join('')}</div>` : ''}
        <div class="wq-actions" style="margin-top:10px"><button type="button" class="qz-btn qz-btn-primary" data-do="make">${QZ.icon('file-text')} Word or print</button><button type="button" class="qz-btn qz-btn-plain" data-do="answers" aria-pressed="${S.answers}">${S.answers ? 'Hide answers' : 'Show answers'}</button>
          ${p.mine && !p.withdrawn ? `<button type="button" class="qz-btn qz-btn-plain" data-do="lock">${QZ.icon('lock')} ${p.locked ? 'Change password' : 'Set password'}</button>` : ''}
          ${p.mine && !p.withdrawn ? '<button type="button" class="qz-btn qz-btn-danger" data-do="back">Take it back</button>' : ''}</div></div>
      <div class="wq-list">${p.questions.map(item).join('')}</div>`;
  }
  function drawOpen() {
    if (S.phone) { const sheet = document.querySelector('#wqSentModal [data-body] .wq'); if (sheet && S.open) sheet.innerHTML = paperHtml(); } else {
      S.root.querySelector('[data-view]').innerHTML = S.open ? paperHtml() : S.rows.length ? '<div class="wq-empty"><small>Choose a paper to read it.</small></div>' : '';
    }
    QZ.icons();
  }
  async function act(b) {
    const v = b.dataset.v;
    switch (b.dataset.do) {
      case 'retry': load(); break;
      case 'box': Object.assign(S, { box: v, page: 0, rows: [], open: null }); load(); break;
      case 'page': S.page += Number(v); S.rows = []; load(); break;
      case 'answers': S.answers = !S.answers; drawOpen(); break;
      case 'open': QZ.busy(b, async () => {
        const id = Number(b.dataset.id);
        let [r] = await Promise.all([V.api('get_paper', { id }), V.loadMath()]);
        if (r.needs_password) r = await askPassword(r.paper);
        if (!r || !alive()) return;
        S.open = r.paper; S.answers = false;
        const listed = S.rows.find(x => x.id === r.paper.id);
        if (listed) listed.seen = true;
        if (S.phone) { const m = QZ.modal({ id: 'wqSentModal', title: 'Question paper', size: 'lg', html: '<div class="wq"></div>' }); m.body.addEventListener('click', e => { const x = e.target.closest('[data-do]'); if (x) act(x); }); }
      }).then(() => { if (alive()) draw(); }).catch(QZ.fail); break;
      case 'make': if (S.open.kind === 'mcq') QZ.openWordExport(S.open.questions, { title: S.open.name }); else QZ.writtenPaper.openMake({ items: S.open.questions, pattern: S.open.pattern, title: S.open.name }); break;
      case 'lock': openLock(S.open); break;
      case 'back': if (await QZ.confirm(`Take back “${S.open.name}”? The exam committee can no longer open it.`)) QZ.busy(b, async () => { await V.api('withdraw_paper', { id: S.open.id }); QZ.toast('Taken back'); S.open = null; document.querySelector('#wqSentModal [data-x]')?.click(); load(); }).catch(QZ.fail); break;
      default:
    }
  }

  // type=text with dots: a password box would make the browser offer to save it, or fill in the portal's own password.
  const secret = (attrs, place) => `<div class="wq-secret"><input type="text" class="qz-input wq-dots" ${attrs} maxlength="100" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${place}"><button type="button" class="wq-link" data-show aria-pressed="false">Show</button></div>`;
  const bindShow = body => body.addEventListener('click', e => { const b = e.target.closest('[data-show]'); if (!b) return; const on = b.previousElementSibling.classList.toggle('wq-dots'); b.textContent = on ? 'Show' : 'Hide'; b.setAttribute('aria-pressed', String(!on)); });

  // Resolves with the opened paper, or null when the person closes the box.
  const askPassword = paper => new Promise(resolve => {
    let result = null;
    const m = QZ.modal({ id: 'wqPasswordModal', title: 'This paper has a password', size: 'sm', onClose: () => resolve(result),
      html: `<div class="wq"><p><b>${esc(paper.name)}</b></p><p class="wq-quiet" style="margin:4px 0 10px">Ask ${esc(paper.created_by_name)} for the password.</p>${secret('data-pass aria-label="Password of the paper"', 'Password')}<p class="wq-warn" data-wrong role="alert"></p></div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-ok>Open</button>' });
    const box = m.body.querySelector('[data-pass]'), ok = m.foot.querySelector('[data-ok]'), wrong = m.body.querySelector('[data-wrong]');
    const go = () => QZ.busy(ok, async () => {
      if (!box.value.trim()) { box.focus(); return; }
      try { result = await V.api('get_paper', { id: paper.id, password: box.value }); m.close(); } catch (err) { wrong.textContent = err.message; box.select(); }
    });
    bindShow(m.body);
    ok.addEventListener('click', go);
    box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    box.focus();
  });
  function openLock(paper) {
    const m = QZ.modal({ id: 'wqLockModal', title: paper.locked ? 'Change the password' : 'Set a password', size: 'sm',
      html: `<div class="wq"><p class="wq-quiet" style="margin-bottom:10px">The committee must type it to open “${esc(paper.name)}”. Give it to them yourself.</p>${secret('data-pass aria-label="New password"', 'At least 4 characters')}</div>`,
      footer: `${paper.locked ? '<button type="button" class="qz-btn qz-btn-danger" data-off>Remove password</button>' : ''}<button type="button" class="qz-btn qz-btn-primary" data-ok>Save password</button>` });
    const box = m.body.querySelector('[data-pass]');
    const save = (b, password) => QZ.busy(b, async () => { const r = await V.api('lock_paper', { id: paper.id, password }); paper.locked = r.locked; QZ.toast(r.locked ? 'Password saved' : 'Password removed'); m.close(); load(); }).catch(QZ.fail);
    bindShow(m.body);
    m.foot.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-off')) save(b, ''); else if (b.hasAttribute('data-ok')) { if (box.value.trim()) save(b, box.value); else box.focus(); } });
    box.focus();
  }

  // what: {kind, ids | questions, pattern, count, name}
  async function send(what) {
    let mine = [];
    try { mine = (await V.api('list_papers', { box: 'sent' })).papers.filter(p => p.kind === what.kind); } catch (_) { /* a new one can still be sent */ }
    const m = QZ.modal({
      id: 'wqSendModal', title: 'Send to the exam committee', size: 'md',
      html: `<div class="wq"><p>${many(what.count, 'question')}, with the answers. Only the exam committee, Cord, VP, Admin and the Principal can open it. Other teachers cannot.</p>
        <label style="display:block;margin-top:12px"><span class="qz-label">Name of the paper</span><input class="qz-input" data-name maxlength="200" value="${esc(what.name || '')}" placeholder="Half Yearly 2027, Nine Mathematics, Set ক"></label>
        ${mine.length ? `<label style="display:block;margin-top:10px"><span class="qz-label">Send as</span><select class="qz-input" data-old><option value="">A new paper</option>${mine.map(p => `<option value="${p.id}">Replace: ${esc(p.name)} (${esc(when(p.sent_at))})</option>`).join('')}</select></label>` : ''}
        <label style="display:block;margin-top:10px"><span class="qz-label">Message (optional)</span><textarea class="qz-input" rows="2" data-note maxlength="1000"></textarea></label>
        <div style="margin-top:10px"><span class="qz-label">Password (optional)</span>${secret('data-pass aria-label="Password (optional)"', 'Leave empty for none')}<small class="wq-quiet" data-hint>${PASS_HINT}</small></div></div>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-go" data-send>Send</button>',
    });
    const $ = s => m.body.querySelector(s), old = $('[data-old]');
    if (old) old.addEventListener('change', () => { const p = mine.find(x => String(x.id) === old.value); if (p) $('[data-name]').value = p.name; $('[data-hint]').textContent = p && p.locked ? 'Leave empty to keep its present password.' : PASS_HINT; });
    bindShow(m.body);
    m.foot.querySelector('[data-send]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      const name = $('[data-name]').value.trim();
      if (!name) { $('[data-name]').classList.add('qz-bad'); $('[data-name]').focus(); return; }
      await V.api('send_paper', { id: old && Number(old.value) ? Number(old.value) : undefined, kind: what.kind, name, note: $('[data-note]').value, ids: what.ids, questions: what.questions, pattern: what.pattern, password: $('[data-pass]').value.trim() || undefined });
      QZ.toast('Sent to the exam committee'); m.close();
    }).catch(QZ.fail));
  }

  QZ.papers = { mount, send };
})();
