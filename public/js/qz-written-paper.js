// Question Bank: the written paper. Questions picked on the Creative and Short answer pages are checked against the
// board pattern (written-rules.js) and made into a Word file or a print. Needs qz-written.js.
(function () {
  'use strict';
  const QZ = window.QZ, W = window.WRITTEN, V = QZ.written, S = V.S, esc = QZ.esc, many = V.many;
  const DOCX_SRC = 'https://cdn.jsdelivr.net/npm/docx@9.5.1/dist/index.iife.js';
  const key = () => `wqPaper:${QZ.userId()}`;
  // items: the questions in order. patternId/custom: chosen by hand for this paper, otherwise it follows class and subject.
  const P = { items: [], patternId: '', custom: null, loaded: '' };

  const store = () => { try { localStorage.setItem(key(), JSON.stringify({ ids: P.items.map(q => q.id), patternId: P.patternId, custom: P.custom })); } catch (_) { /* private mode */ } };
  async function reload() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key()) || '{}'); } catch (_) { /* start empty */ }
    P.patternId = saved.patternId || ''; P.custom = saved.custom || null;
    if (!saved.ids || !saved.ids.length) { P.items = []; draw(); return; }
    try {
      const [r] = await Promise.all([V.api('get_written', { ids: saved.ids }), V.loadMath()]);
      P.items = r.questions.filter(q => !q.archived);
      store(); draw(); if (V.alive() && S.rows.length) V.renderList();
    } catch (err) { console.error(err); }
  }
  const isIt = (q, id) => q.id === id || (q.twin && q.twin.id === id);
  const has = id => P.items.some(q => isIt(q, id));
  function toggle(q) {
    if (has(q.id)) P.items = P.items.filter(x => !isIt(x, q.id)); else P.items.push(q);
    if (!P.items.length) { P.patternId = ''; P.custom = null; }
    store(); draw();
  }

  function pattern() {
    const first = P.items[0] || {}, cls = first.class_name || S.filters.class_name, sub = first.subject || S.filters.subject;
    const auto = W.patternFor(cls, sub, S.patterns);
    if (!P.patternId) return auto;
    const base = W.PATTERNS.find(p => p.id === P.patternId) || auto;
    if (P.custom) return { ...W.cleanPattern(P.custom, base), changed: true, mine: true };
    return S.patterns[base.id] ? { ...W.cleanPattern(S.patterns[base.id], base), changed: true } : base;
  }
  const patternLine = p => {
    const bits = [p.cq && `${p.cq.set} creative, answer ${p.cq.answer}`, p.sq && `${p.sq.set} short, answer ${p.sq.answer}`].filter(Boolean);
    return `${bits.join(' · ') || 'No written questions'} = ${W.paperMarks(p)} marks`;
  };
  const origin = p => (p.mine ? 'Changed for this paper' : p.changed ? 'The school’s own numbers' : p.no_cq ? 'The board sets no creative questions for this subject' : p.borrowed ? 'SSC pattern, used here for a lower class' : p.stage === 'HSC' ? 'HSC pattern, from published mark lists' : 'NCTB pattern, SSC 2026 onward');
  const title = q => (q.kind === 'sq' ? (q.parts[0] || {}).text : q.stem || (q.parts[0] || {}).text) || 'Picture question';

  function panelHtml() {
    const p = pattern(), checks = W.checkPaper(P.items, p);
    const pairs = P.items.filter(q => q.twin).length;
    const classes = new Set(P.items.map(q => `${q.class_name}|${q.subject}`)).size;
    return `<div class="wq-paper">
      <h3 class="qz-font">Question paper</h3>
      <p class="wq-quiet">${esc(p.stage)} ${esc(p.name)}: ${esc(patternLine(p))}</p>
      <p class="wq-quiet">${esc(origin(p))}${p.note ? `. ${esc(p.note)}` : ''} <button type="button" class="wq-link" data-act="pattern">Change</button></p>
      ${P.items.length ? `<div class="wq-checks">${checks.map(c => `<p class="${c.ok ? 'yes' : 'no'}"><b>${c.ok ? '✓' : '!'}</b><span>${esc(c.text)}</span></p>`).join('')}${classes > 1 ? '<p class="no"><b>!</b><span>The questions are of more than one class or subject</span></p>' : ''}${pairs ? `<p class="${pairs === P.items.length ? 'yes' : 'no'}"><b>${pairs === P.items.length ? '✓' : '!'}</b><span>${pairs === P.items.length ? 'Every question is in both versions' : `${pairs} of ${P.items.length} questions are in both versions`}</span></p>` : ''}</div><ol>${P.items.map((q, i) => `<li><span title="${esc(title(q))}"><b>${q.kind === 'cq' ? 'CQ' : 'SQ'}${q.twin ? ' BV+EV' : ''}</b> ${V.mathText(title(q).split('\n')[0])}</span>
          <button type="button" data-act="up" data-id="${q.id}" aria-label="Move up" ${i ? '' : 'disabled style="opacity:.3"'}>↑</button><button type="button" data-act="off" data-id="${q.id}" aria-label="Take off the paper">✕</button></li>`).join('')}</ol>
        <div class="wq-actions"><button type="button" class="qz-btn qz-btn-primary" data-act="make">${QZ.icon('file-text')} Make question paper</button>
          <button type="button" class="qz-btn qz-btn-go" data-act="send">${QZ.icon('send')} Send to exam committee</button>
          <button type="button" class="qz-btn qz-btn-plain" data-act="excel">Excel</button><button type="button" class="qz-btn qz-btn-plain" data-act="empty">Empty</button></div>`
        : '<p style="margin-top:8px">Press <b>Add to paper</b> on a question. Creative and short questions go on the same paper.</p>'}</div>`;
  }
  function draw() {
    if (!V.alive()) return;
    const slot = S.root.querySelector('[data-paper]'), sheet = document.querySelector('#wqPaperModal [data-body] .wq');
    if (!slot) return;
    if (S.phone) slot.innerHTML = P.items.length && !QZ.readOnly() ? `<button type="button" class="qz-btn qz-btn-go" style="width:100%" data-act="sheet">${QZ.icon('file-text')} Paper: ${many(P.items.length, 'question')}</button>` : '';
    else slot.innerHTML = QZ.readOnly() ? '' : `<div class="wq-box">${panelHtml()}</div>`;
    if (sheet) sheet.innerHTML = panelHtml();
    QZ.icons();
  }
  function openSheet() {
    const m = QZ.modal({ id: 'wqPaperModal', title: 'Your paper', html: '<div class="wq"></div>' });
    m.body.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b); });
    draw();
  }

  async function act(b) {
    const id = Number(b.dataset.id), i = P.items.findIndex(q => q.id === id);
    const redraw = () => { store(); draw(); V.renderList(); };
    switch (b.dataset.act) {
      case 'sheet': openSheet(); break;
      case 'off': P.items = P.items.filter(q => q.id !== id); redraw(); break;
      case 'up': if (i > 0) P.items.splice(i - 1, 0, ...P.items.splice(i, 1)); redraw(); break;
      case 'empty': if (await QZ.confirm('Take every question off this paper? The questions stay in the bank.')) { P.items = []; P.patternId = ''; P.custom = null; redraw(); } break;
      case 'excel': QZ.busy(b, () => { const rows = k => P.items.filter(q => q.kind === k).flatMap((q, i) => W.bothOf(q).map(x => ({ ...x, pair: q.twin ? `P${i + 1}` : '' }))); return V.writeBook(rows('cq'), rows('sq'), 'Written_questions'); }).catch(QZ.fail); break;
      case 'pattern': openPattern(); break;
      case 'make': openMake(); break;
      case 'send': QZ.papers.send({ kind: 'written', ids: P.items.map(q => q.id), pattern: pattern(), count: P.items.length, name: [P.items[0].class_name, P.items[0].subject].join(' ') }); break;
      default:
    }
  }

  // ── Pattern ───────────────────────────────────────────────────────────────
  function openPattern() {
    let p = QZ.clone(pattern());
    const m = QZ.modal({
      id: 'wqPatternModal', title: 'Question pattern', size: 'md', html: '<div class="wq"></div>',
      footer: `${S.canSetPatterns ? '<button type="button" class="qz-btn qz-btn-plain" data-b="school">Save for the whole school</button>' : ''}<button type="button" class="qz-btn qz-btn-primary" data-b="use">Use for this paper</button>`,
    });
    const box = m.body.querySelector('.wq');
    const num = (path, label, value) => `<label><span class="qz-label">${label}</span><input type="number" class="qz-input" min="0" data-n="${path}" value="${value}"></label>`;
    const render = () => {
      box.innerHTML = `<label><span class="qz-label">Board pattern</span><select class="qz-input" data-base>${W.PATTERNS.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${x.stage}: ${esc(x.name)}</option>`).join('')}</select></label>
        <p class="wq-quiet" style="margin:6px 0">${esc(origin(p))}${p.note ? `. ${esc(p.note)}` : ''}</p>
        <div class="wq-box">${QZ.switchHtml('data-on="cq"', !!p.cq, 'Creative questions')}
          ${p.cq ? `<div class="wq-nums" style="margin-top:8px">${num('cq.set', 'On the paper', p.cq.set)}${num('cq.answer', 'To answer', p.cq.answer)}${num('cq.marks', 'Marks each', p.cq.marks)}</div>
          <div class="wq-secs">${p.cq.sections.length ? '<div class="wq-quiet"><span>Section</span><span>Set</span><span>Min.</span><span></span></div>' : ''}${p.cq.sections.map((s, i) => `<div><input class="qz-input" data-s="name" data-i="${i}" value="${esc(s.name)}" aria-label="Section name"><input type="number" min="0" class="qz-input" data-s="set" data-i="${i}" value="${s.set}" aria-label="Questions set"><input type="number" min="0" class="qz-input" data-s="min" data-i="${i}" value="${s.min}" aria-label="Least to answer"><button type="button" class="wq-x" data-del="${i}" aria-label="Remove section">✕</button></div>`).join('')}</div>
          <button type="button" class="wq-link" data-add>+ Add a section</button>` : ''}</div>
        <div class="wq-box">${QZ.switchHtml('data-on="sq"', !!p.sq, 'Short-answer questions')}${p.sq ? `<div class="wq-nums" style="margin-top:8px">${num('sq.set', 'On the paper', p.sq.set)}${num('sq.answer', 'To answer', p.sq.answer)}${num('sq.marks', 'Marks each', p.sq.marks)}</div>` : ''}</div>
        <p class="wq-ok" data-sum>${patternLine(p)}</p>${p.changed || p.mine ? '<button type="button" class="wq-link" data-reset>Back to the board’s numbers</button>' : ''}`;
    };
    const board = id => ({ ...QZ.clone(W.PATTERNS.find(x => x.id === id)), changed: false });
    render();
    box.addEventListener('input', e => {
      const t = e.target;
      if (t.dataset.n) { const [a, k] = t.dataset.n.split('.'); p[a][k] = Number(t.value) || 0; } else if (t.dataset.s) p.cq.sections[t.dataset.i][t.dataset.s] = t.dataset.s === 'name' ? t.value : Number(t.value) || 0; else return;
      box.querySelector('[data-sum]').textContent = patternLine(p);
    });
    box.addEventListener('change', e => {
      const t = e.target;
      if (t.hasAttribute('data-base')) { const own = S.patterns[t.value]; p = own ? { ...W.cleanPattern(own, board(t.value)), changed: true } : board(t.value); render(); }
      if (t.dataset.on) { const b = board(p.id); p[t.dataset.on] = t.checked ? b[t.dataset.on] || (t.dataset.on === 'cq' ? { set: 8, answer: 5, marks: 10, sections: [] } : { set: 15, answer: 10, marks: 2 }) : null; render(); }
    });
    let back = false;
    box.addEventListener('click', e => {
      if (e.target.closest('[data-add]')) { p.cq.sections.push({ name: '', set: 1, min: 0 }); render(); }
      const d = e.target.closest('[data-del]');
      if (d) { p.cq.sections.splice(Number(d.dataset.del), 1); render(); }
      if (e.target.closest('[data-reset]')) { p = board(p.id); back = true; render(); }
    });
    m.foot.addEventListener('click', e => {
      const b = e.target.closest('[data-b]');
      if (!b) return;
      if (b.dataset.b === 'use') { P.patternId = p.id; P.custom = { cq: p.cq, sq: p.sq, format: p.format }; store(); draw(); m.close(); return; }
      QZ.busy(b, async () => {
        const untouched = back && JSON.stringify([p.cq, p.sq]) === JSON.stringify([board(p.id).cq, board(p.id).sq]);
        S.patterns = (await V.api('save_written_pattern', { id: p.id, pattern: untouched ? null : { cq: p.cq, sq: p.sq, format: p.format } })).patterns;
        P.patternId = p.id; P.custom = null; store(); draw(); m.close(); QZ.toast('Every teacher gets this pattern now');
      }).catch(QZ.fail);
    });
  }

  // ── Making the paper ──────────────────────────────────────────────────────
  const WORDS = {
    bn: { cq: 'সৃজনশীল প্রশ্ন', sq: 'সংক্ষিপ্ত-উত্তর প্রশ্ন', time: 'সময়', full: 'পূর্ণমান', cls: 'শ্রেণি', subject: 'বিষয়', set: 'সেট', guide: 'উত্তর ও নম্বর নির্দেশিকা', note: 'ডান পাশের সংখ্যা প্রশ্নের পূর্ণমান জ্ঞাপক।' },
    en: { cq: 'Creative Questions', sq: 'Short-Answer Questions', time: 'Time', full: 'Full marks', cls: 'Class', subject: 'Subject', set: 'Set', guide: 'Answers and marking guide', note: 'The figures on the right show full marks.' },
  };
  // Everything on the page in order, once, for both Word and print.
  function layout(o) {
    const p = o.pattern || pattern(), items = o.items || P.items, t = WORDS[o.lang], n = v => (o.lang === 'bn' ? W.bnNum(v) : String(v)), { cq, sq } = W.arrange(items, p), L = W.LETTERS[o.lang], out = [];
    let no = 0;
    const end = o.lang === 'bn' ? '।' : '.';
    const sum = b => `${n(b.answer)} × ${n(b.marks)} = ${n(b.answer * b.marks)}`;
    if (cq.length) {
      out.push({ type: 'part', text: t.cq, right: p.cq ? sum(p.cq) : '' });
      if (p.cq) out.push({ type: 'rule', text: W.instruction(p.cq, 'cq', o.lang) });
      cq.forEach((b, i) => {
        if (b.name) out.push({ type: 'section', text: o.lang === 'bn' ? `${L[i] || ''} বিভাগ: ${b.name}` : `Section ${(L[i] || '').toUpperCase()}: ${b.name}` });
        b.items.forEach(q => out.push({ type: 'cq', no: n(++no) + end, q, parts: q.parts.map((x, k) => ({ ...x, letter: `${L[k]}.`, mark: n(x.marks) })) }));
      });
    }
    if (sq.length) {
      no = 0;
      out.push({ type: 'part', text: t.sq, right: p.sq ? sum(p.sq) : '' });
      if (p.sq) out.push({ type: 'rule', text: W.instruction(p.sq, 'sq', o.lang) });
      sq.forEach(q => out.push({ type: 'sq', no: n(++no) + end, q, part: q.parts[0], mark: n(q.parts[0].marks) }));
    }
    const total = (cq.length && p.cq ? p.cq.answer * p.cq.marks : 0) + (sq.length && p.sq ? p.sq.answer * p.sq.marks : 0);
    return { blocks: out, t, total: n(total) };
  }
  const facts = (o, x) => [[`${x.t.cls}: ${o.cls}`, o.cls], [`${x.t.subject}: ${o.subject}`, o.subject], [`${x.t.set}: ${o.set}`, o.set]].filter(f => f[1]).map(f => f[0]).join('     ');

  // ── Word ──
  // KaTeX turns the equation into MathML; this turns that into Word's own, editable equation.
  function wordMath(d, tex) {
    const doc = new DOMParser().parseFromString(window.katex.renderToString(tex, { output: 'mathml', throwOnError: true, strict: 'ignore' }), 'text/html');
    const kids = el => [...el.children].flatMap(conv);
    const one = el => { const r = conv(el); return r.length ? r : [new d.MathRun('')]; };
    const MARKS = { '→': '\u20D7', '‾': '\u0305', '¯': '\u0305', 'ˉ': '\u0305', '^': '\u0302', 'ˆ': '\u0302', '˙': '\u0307', '~': '\u0303', '˜': '\u0303' };
    function conv(el) {
      const c = [...el.children];
      switch (el.localName) {
        case 'annotation': return [];
        case 'mi': case 'mn': case 'mo': case 'mtext': case 'ms': { const s = el.textContent.replace(/[\u2061-\u2064]/g, ''); return s ? [new d.MathRun(s)] : []; }
        case 'mspace': return [new d.MathRun(' ')];
        case 'mfrac': return [new d.MathFraction({ numerator: one(c[0]), denominator: one(c[1]) })];
        case 'msup': return [new d.MathSuperScript({ children: one(c[0]), superScript: one(c[1]) })];
        case 'msub': case 'munder': return [new d.MathSubScript({ children: one(c[0]), subScript: one(c[1]) })];
        case 'msubsup': case 'munderover': return [new d.MathSubSuperScript({ children: one(c[0]), subScript: one(c[1]), superScript: one(c[2]) })];
        case 'mover': { const mark = MARKS[c[1].textContent.trim()]; return mark ? [new d.MathRun([...c[0].textContent].map(ch => ch + mark).join(''))] : [new d.MathSuperScript({ children: one(c[0]), superScript: one(c[1]) })]; }
        case 'msqrt': return [new d.MathRadical({ children: kids(el) })];
        case 'mroot': return [new d.MathRadical({ children: one(c[0]), degree: one(c[1]) })];
        case 'mtable': throw new Error('table'); // matrices and the like stay as written
        default: return kids(el);
      }
    }
    return new d.Math({ children: kids(doc.querySelector('math')) });
  }
  async function makeWord(o) {
    await Promise.all([QZ.loadScript(DOCX_SRC, () => window.docx), V.loadMath()]);
    const d = window.docx, x = layout(o), WIDTH = 9638;
    const urls = (o.items || P.items).flatMap(q => [q.image, ...q.parts.map(p => p.image)]).filter(Boolean);
    const { pictures, missing } = await QZ.loadPictures(urls.map(image => ({ image })));
    const FONT = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: 'Times New Roman', cs: 'Nirmala UI' };
    let plain = 0;
    const run = (text, extra) => new d.TextRun({ text, font: FONT, ...(extra || {}) });
    const words = (text, extra) => String(text || '').split('\n').map((line, i) => run(line, { break: i ? 1 : 0, ...(extra || {}) }));
    const rich = (text, extra) => window.CCPC_MATH.split(W.stackFractions(text)).flatMap(s => {
      if (!s.tex) return words(s.text, extra);
      try { return [wordMath(d, s.tex)]; } catch (_) { plain++; return [run(s.raw, extra)]; }
    });
    const para = (children, extra) => new d.Paragraph({ children, spacing: { after: 60 }, ...(extra || {}) });
    const right = [{ type: d.TabStopType.RIGHT, position: WIDTH }];
    const pic = (url, left) => {
      const p = url && pictures.get(url);
      if (!p) return [];
      const k = Math.min(1, 400 / p.width, 240 / p.height);
      return [para([new d.ImageRun({ type: p.type, data: p.data, transformation: { width: Math.round(p.width * k), height: Math.round(p.height * k) } })], { indent: { left }, keepNext: true })];
    };
    const centre = (text, size) => para([run(text, { bold: true, size })], { alignment: d.AlignmentType.CENTER, spacing: { after: 40 } });
    const kids = [];
    if (o.inst) kids.push(centre(o.inst, 30));
    if (o.title) kids.push(centre(o.title, 26));
    if (facts(o, x)) kids.push(centre(facts(o, x), 23));
    kids.push(para([run(o.time ? `${x.t.time}: ${o.time}` : '', { bold: true }), run(`\t${x.t.full}: ${x.total}`, { bold: true })], { tabStops: right, spacing: { before: 80, after: 80 }, border: { bottom: { style: d.BorderStyle.SINGLE, size: 8, color: '000000', space: 4 } } }));
    if (o.marks) kids.push(para([run(x.t.note, { italics: true, size: 20 })]));
    const hang = { left: 510, hanging: 510 }, sub = { left: 1020, hanging: 510 };
    x.blocks.forEach(b => {
      if (b.type === 'part') kids.push(para([run(b.text, { bold: true, size: 25 }), run(`\t${b.right}`, { bold: true })], { tabStops: right, keepNext: true, spacing: { before: 200, after: 40 } }));
      if (b.type === 'rule') kids.push(para([run(b.text, { italics: true })], { keepNext: true }));
      if (b.type === 'section') kids.push(para([run(b.text, { bold: true, size: 23 })], { alignment: d.AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 40 } }));
      if (b.type === 'cq') {
        kids.push(para([run(`${b.no}\t`, { bold: true }), ...rich(b.q.stem)], { indent: hang, tabStops: [{ type: d.TabStopType.LEFT, position: 510 }], keepNext: true, spacing: { before: 140, after: 60 } }), ...pic(b.q.image, 510));
        b.parts.forEach((p, i) => { kids.push(para([run(`${p.letter}\t`, { bold: true }), ...rich(p.text), ...(o.marks ? [run(`\t${p.mark}`)] : [])], { indent: sub, tabStops: [{ type: d.TabStopType.LEFT, position: 1020 }, ...right], keepNext: i < b.parts.length - 1, spacing: { after: 30 } }), ...pic(p.image, 1020)); });
      }
      if (b.type === 'sq') kids.push(para([run(`${b.no}\t`, { bold: true }), ...rich(b.part.text), ...(o.marks ? [run(`\t${b.mark}`)] : [])], { indent: hang, tabStops: [{ type: d.TabStopType.LEFT, position: 510 }, ...right] }), ...pic(b.part.image, 510));
    });
    if (o.answers) {
      kids.push(para([run(x.t.guide, { bold: true, size: 26 })], { pageBreakBefore: true, alignment: d.AlignmentType.CENTER }));
      x.blocks.forEach(b => {
        if (b.type === 'part') kids.push(para([run(b.text, { bold: true })], { keepNext: true, spacing: { before: 160, after: 40 } }));
        (b.type === 'cq' ? b.parts.map((p, i) => [i ? '' : b.no, p.letter, p]) : b.type === 'sq' ? [[b.no, '', { ...b.part, mark: b.mark }]] : [])
          .forEach(([no, letter, p]) => kids.push(para([run([no, letter].filter(Boolean).join(' ') + '  ', { bold: true }), ...rich(p.answer || '—'), run(`  [${p.mark}]`)], { indent: { left: 510 }, spacing: { after: 30 } })));
      });
    }
    const file = new d.Document({
      creator: 'CCPC Faculty Portal', title: o.title || 'Question paper', styles: { default: { document: { run: { font: FONT, size: 23 } } } },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1134, right: 1134 } } }, children: kids }],
    });
    return { blob: await d.Packer.toBlob(file), missing, plain };
  }

  // ── Print ──
  // One paper, or several (o.sheets) each starting on a new page.
  function sheetHtml(o) {
    const x = layout(o), m = V.mathText, pic = u => (u ? `<img src="${esc(u)}" alt="">` : '');
    const mark = v => (o.marks ? `<span class="m">${v}</span>` : '');
    const body = x.blocks.map(b => ({
      part: () => `<h2><span>${esc(b.text)}</span><span>${esc(b.right)}</span></h2>`, rule: () => `<p class="rule">${esc(b.text)}</p>`, section: () => `<h3>${esc(b.text)}</h3>`,
      cq: () => `<div class="q"><b>${b.no}</b><div><div>${m(b.q.stem)}${pic(b.q.image)}</div>${b.parts.map(p => `<div class="p"><b>${p.letter}</b><div>${m(p.text)}${pic(p.image)}</div>${mark(p.mark)}</div>`).join('')}</div></div>`,
      sq: () => `<div class="q"><b>${b.no}</b><div class="p s"><div>${m(b.part.text)}${pic(b.part.image)}</div>${mark(b.mark)}</div></div>`,
    }[b.type]())).join('');
    const guide = o.answers ? `<section class="guide"><h1>${x.t.guide}</h1>${x.blocks.map(b => (b.type === 'part' ? `<h2><span>${esc(b.text)}</span></h2>` : b.type === 'cq' ? `<div class="q"><b>${b.no}</b><div>${b.parts.map(p => `<div class="p"><b>${p.letter}</b><div>${m(p.answer || '—')}</div><span class="m">${p.mark}</span></div>`).join('')}</div></div>` : b.type === 'sq' ? `<div class="q"><b>${b.no}</b><div class="p s"><div>${m(b.part.answer || '—')}</div><span class="m">${b.mark}</span></div></div>` : '')).join('')}</section>` : '';
    return `<article lang="${o.lang}">${o.inst ? `<h1>${esc(o.inst)}</h1>` : ''}${o.title ? `<div class="sub">${esc(o.title)}</div>` : ''}<div class="sub">${esc(facts(o, x))}</div>
      <div class="line"><span>${o.time ? `${x.t.time}: ${esc(o.time)}` : ''}</span><span>${x.t.full}: ${x.total}</span></div>${o.marks ? `<p class="note">${x.t.note}</p>` : ''}${body}${guide}</article>`;
  }
  function printHtml(o) {
    const sheets = o.sheets || [o];
    return `<!doctype html><html lang="${sheets[0].lang}"><head><meta charset="utf-8"><title>${esc(sheets[0].title || 'Question paper')}</title><link rel="stylesheet" href="${window.CCPC_MATH ? window.CCPC_MATH.CSS_URL : ''}">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+Bengali:wght@400;700&display=swap"><style>
      @page{size:A4;margin:14mm}body{font:12pt/1.5 'Times New Roman','Noto Serif Bengali',serif;color:#000;margin:0;max-width:182mm}h1{font-size:15pt;text-align:center;margin:0 0 2mm}.sub{text-align:center;font-weight:700;white-space:pre-wrap}
      .line,h2{display:flex;justify-content:space-between;gap:8mm}.line{font-weight:700;border-bottom:1.5px solid #000;padding-bottom:1mm;margin:2mm 0}h2{font-size:12.5pt;margin:5mm 0 1mm}h3{font-size:12pt;text-align:center;margin:3mm 0 1mm}.rule,.note{font-style:italic;margin:0 0 2mm}
      .q{display:grid;grid-template-columns:9mm minmax(0,1fr);margin-bottom:3.5mm;break-inside:avoid}.p{display:grid;grid-template-columns:8mm minmax(0,1fr) auto;gap:0 2mm;margin-top:1.4mm}.p.s{margin-top:0;grid-template-columns:minmax(0,1fr) auto}.m{min-width:6mm;text-align:right}.wq-text{white-space:pre-wrap}
      img{display:block;max-width:110mm;max-height:65mm;margin:2mm 0}.guide,article+article{break-before:page}</style></head><body>${sheets.map(sheetHtml).join('')}</body></html>`;
  }

  // sent: {items, pattern, title} of a paper the Exam Committee opened; without it, this teacher's own paper.
  function openMake(sent) {
    const items = sent ? sent.items : P.items, first = items[0], p = (sent && sent.pattern) || pattern(), bad = W.checkPaper(items, p).filter(c => !c.ok);
    const bn = items.filter(V.isBangla).length >= items.length / 2, val = (id, label, value, place) => `<label><span class="qz-label">${label}</span><input class="qz-input" data-o="${id}" value="${esc(value)}" placeholder="${esc(place || '')}"></label>`;
    const pairs = items.filter(q => q.twin).length;
    const noAnswer = items.reduce((n, q) => n + (q.parts.some(x => !x.answer) ? 1 : 0), 0);
    const m = QZ.modal({
      id: 'wqMakeModal', title: 'Make question paper', size: 'lg',
      html: `<div class="wq">${bad.length ? `<div class="wq-error"><b>Not yet the board pattern.</b> You can still make the paper.<ul>${bad.map(c => `<li>${esc(c.text)}</li>`).join('')}</ul></div>` : '<p class="wq-ok">✓ This paper fits the pattern.</p>'}
        ${val('inst', 'Institution', QZ.INSTITUTION)}<div class="wq-grid">${val('title', 'Exam', sent ? sent.title : '', 'Half Yearly Examination 2027')}${val('cls', 'Class', first.class_name)}${val('subject', 'Subject', first.subject)}${val('set', 'Set', '', 'ক')}${val('time', 'Time', '', bn ? '২ ঘণ্টা ৩০ মিনিট' : '2 hours 30 minutes')}
          ${pairs ? `<label><span class="qz-label">Version</span><select class="qz-input" data-o="version"><option value="both">Both, two papers</option><option>Bangla Version</option><option>English Version</option></select></label>` : ''}
          <label ${pairs ? 'hidden' : ''}><span class="qz-label">Headings in</span><select class="qz-input" data-o="lang"><option value="bn" ${bn ? 'selected' : ''}>বাংলা</option><option value="en" ${bn ? '' : 'selected'}>English</option></select></label></div>
        <div class="wq-more" style="margin-top:12px">${QZ.switchHtml('data-o="marks"', true, 'Show marks')}${QZ.switchHtml('data-o="answers"', false, 'Add the answers on a separate page')}</div>${pairs && pairs < items.length ? `<p class="wq-warn">${many(items.length - pairs, 'question')} in one version only. They go on both papers as they are.</p>` : ''}${noAnswer ? `<p class="wq-quiet">${many(noAnswer, 'question')} without a full answer.</p>` : ''}</div>`,
      footer: `<button type="button" class="qz-btn qz-btn-plain" data-go="print">${QZ.icon('printer')} Print or PDF</button><button type="button" class="qz-btn qz-btn-primary" data-go="word">${QZ.icon('file-text')} Download Word</button>`,
    });
    const options = () => ({ ...Object.fromEntries([...m.body.querySelectorAll('[data-o]')].map(e => [e.dataset.o, e.type === 'checkbox' ? e.checked : e.value.trim()])), items, pattern: p });
    // the papers to make: one, or one for each version
    const papers = () => {
      const o = options();
      if (!pairs) return [o];
      return (o.version === 'both' ? ['Bangla Version', 'English Version'] : [o.version]).map(v => ({ ...o, version: v, lang: v === 'Bangla Version' ? 'bn' : 'en', items: W.inVersion(items, v) }));
    };
    const used = () => !sent && V.api('mark_written_used', { ids: P.items.map(q => q.id) }).catch(console.error);
    m.foot.addEventListener('click', e => {
      const b = e.target.closest('[data-go]');
      if (!b) return;
      const all = papers();
      if (b.dataset.go === 'print') {
        const w = window.open('', '_blank'); // opened by the click itself, or the browser blocks it
        if (!w) { QZ.toast('Allow pop-ups for this site to print.', 'error'); return; }
        V.loadMath().then(() => { w.document.write(printHtml({ sheets: all })); w.document.close(); const go = () => setTimeout(() => { w.focus(); w.print(); }, 400); if (w.document.readyState === 'complete') go(); else w.addEventListener('load', go); });
        used();
        return;
      }
      QZ.busy(b, async () => {
        const r = { missing: 0, plain: 0 };
        for (const o of all) {
          const one = await makeWord(o);
          r.missing += one.missing || 0; r.plain += one.plain || 0;
          QZ.download(one.blob, `${QZ.safeName([o.title, o.cls, o.subject, o.version].filter(Boolean).join(' ') || 'Question paper')}.docx`);
          if (all.length > 1) await new Promise(ok => setTimeout(ok, 600)); // browsers drop a second download that comes at once
        }
        used();
        if (r.missing || r.plain) QZ.toast([r.missing && `${many(r.missing, 'picture')} could not be added`, r.plain && `${many(r.plain, 'equation')} left as typed`].filter(Boolean).join('; '), 'info'); else { QZ.toast(all.length > 1 ? 'Two Word files ready, one for each version' : 'Word file ready'); m.close(); }
      }).catch(QZ.fail);
    });
  }

  QZ.writtenPaper = { P, draw, reload, has, toggle, act, pattern, patternLine, openMake, makeWord, printHtml };
})();
