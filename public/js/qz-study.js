// Study Material & Reviews: add PDFs, videos and flashcards for a class, and
// check the flashcards, questions and material students send in.
// Loaded with the other quiz tools; uses the QZ helpers from qz-common.js.
// API: app/api/study-admin/route.js.
(function () {
  'use strict';

  const QZ = (window.QZ = window.QZ || {});
  const esc = QZ.esc;

  const STATUS = {
    pending: ['Waiting', 'bg-amber-50 text-amber-800'],
    approved: ['Approved', 'bg-emerald-50 text-emerald-700'],
    returned: ['Sent back', 'bg-sky-50 text-sky-700'],
    rejected: ['Rejected', 'bg-rose-50 text-rose-700'],
    removed: ['Removed', 'bg-slate-100 text-slate-500'],
  };

  let host = null;
  let view = 'waiting';
  let everyone = false;
  let items = [];
  let materials = [];     // sent by students (Waiting, Checked) or my own (Material)
  let lists = { classes: [], tags: [] };
  let canSeeAll = false;
  let me = '';
  let pick = {};          // All material / Flashcards: chosen class, subject, chapter, topic and search words
  let allCards = false;   // Flashcards: everyone's, not only mine
  let versionPref = null; // Flashcards: 'Bangla Version', 'English Version' or null (both), saved for this teacher
  let seq = 0;

  async function api(action, payload) {
    let res;
    try {
      res = await fetch('/api/study-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: payload || {}, user_id: QZ.userId() }),
      });
    } catch (_) {
      throw new Error('No connection. Check your internet and try again.');
    }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.result !== 'success') {
      const err = new Error((body && body.message) || `Server error (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  const chip = (label, status) => `<span class="qz-chip ${STATUS[status][1]}">${label}: ${STATUS[status][0]}</span>`;
  const who = r => [r.student_name, [r.student_class, r.student_section].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  const tags = r => [`Class ${r.class_name}${r.session ? ` (${r.session})` : ''}${r.version ? ` · ${r.version}` : ''}`, r.subject, r.chapter, r.topic].join(' › ');

  // The parts this teacher may decide on (a class reviewer may have only one).
  const may = (r, part) => !r.may || r.may[part];
  const toDecide = (r, part) => r[`${part}_status`] === 'pending' && may(r, part);

  const pictureCount = card => QZ.card.picsOf(card, 'front').length + QZ.card.picsOf(card, 'back').length;

  function rowHtml(r) {
    const open = toDecide(r, 'card') || toDecide(r, 'question');
    return `
      <article class="bg-white rounded-3xl border-2 border-slate-200 p-3 md:p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div class="min-w-0 grow">
          <p class="text-[11px] font-bold text-slate-400 break-words">${esc(tags(r))}</p>
          <p class="font-black text-slate-800 text-sm break-words">${esc(r.card.front || 'Picture card')}${pictureCount(r.card) ? ` <span class="font-bold text-slate-400">· 📷 ${pictureCount(r.card)}</span>` : ''}</p>
          <p class="text-xs font-bold text-slate-500 break-words">${esc(who(r))} · ${esc(QZ.fmtDateTime(r.submitted_at))}${everyone || String(r.teacher_id) !== String(QZ.userId()) ? ` · for ${esc(r.teacher_name)}` : ''}</p>
          <p class="flex flex-wrap gap-1 mt-1">${chip('Card', r.card_status)}${chip('Question', r.question_status)}</p>
        </div>
        <div class="flex gap-2 md:shrink-0">
          ${open ? `<button type="button" class="qz-btn qz-btn-primary grow md:grow-0" data-open="${r.id}">${QZ.icon('check-check', 'h-3.5 w-3.5')} Check</button>`
    : `<button type="button" class="qz-btn qz-btn-plain grow md:grow-0" data-open="${r.id}">${QZ.icon('eye', 'h-3.5 w-3.5')} View</button>`}
          ${r.card_status === 'approved' && may(r, 'card') ? `<button type="button" class="qz-btn qz-btn-plain" data-remove="${r.id}">${QZ.icon('eye-off', 'h-3.5 w-3.5')} Remove card</button>` : ''}
        </div>
      </article>`;
  }

  const isFile = m => m.kind === 'pdf' || m.kind === 'video';
  const kindName = { pdf: 'PDF', video: 'Video', youtube: 'YouTube', link: 'Video link' };
  const safeLink = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');
  // data-opened: opening a colleague's material earns them XP
  const openLink = m => `<a class="qz-btn qz-btn-plain" data-opened="${m.id}" href="${esc(safeLink(m.url))}" target="_blank" rel="noopener">${QZ.icon('external-link', 'h-3.5 w-3.5')} Open</a>`;

  function materialHtml(m) {
    const mine = view === 'material';
    return `
      <article class="bg-white rounded-3xl border-2 border-slate-200 p-3 md:p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div class="min-w-0 grow">
          <p class="text-[11px] font-bold text-slate-400 break-words">${esc(tags(m))}</p>
          <p class="font-black text-slate-800 text-sm break-words">${esc(m.title)}</p>
          <p class="text-xs font-bold text-slate-500 break-words">${kindName[m.kind]} · ${mine ? esc(m.owner_name) : `${esc(m.owner_name)} · ${esc(m.owner_class)}`} · ${esc(QZ.fmtDateTime(m.created_at))}</p>
          ${mine ? '' : `<p class="flex flex-wrap gap-1 mt-1">${chip('Material', m.status)}</p>`}
        </div>
        <div class="flex flex-wrap gap-2 md:shrink-0">
          ${openLink(m)}
          ${m.status === 'pending' ? `<button type="button" class="qz-btn qz-btn-primary grow md:grow-0" data-check="${m.id}">${QZ.icon('check-check', 'h-3.5 w-3.5')} Check</button>` : ''}
          ${m.status === 'approved' ? `<button type="button" class="qz-btn qz-btn-plain" data-drop-material="${m.id}">${QZ.icon('eye-off', 'h-3.5 w-3.5')} Remove</button>` : ''}
        </div>
      </article>`;
  }

  // ── All material, filed by class, subject, chapter and topic ─────────────

  const LEVELS = ['class_name', 'subject', 'chapter', 'topic'];
  const LEVEL_ALL = ['All classes', 'All subjects', 'All chapters', 'All topics'];

  // Any word, typing mistakes and part words included; the closest matches come first.
  const searchIndex = new WeakMap();
  function searchWords(m) {
    let idx = searchIndex.get(m);
    if (!idx) {
      idx = QZ.fuzzy.index(view === 'cards'
        ? [{ text: m.topic, weight: 1 }, { text: m.chapter, weight: 0.8 }, { text: m.subject, weight: 0.6 }, { text: m.class_name, weight: 0.4 }, { text: m.front, weight: 0.95 }, { text: m.back, weight: 0.75 }, { text: m.by, weight: 0.5 }]
        : [{ text: m.title, weight: 1 }, { text: m.topic, weight: 0.9 }, { text: m.chapter, weight: 0.8 }, { text: m.subject, weight: 0.6 }, { text: m.class_name, weight: 0.4 }, { text: m.owner_name, weight: 0.6 }]);
      searchIndex.set(m, idx);
    }
    return idx;
  }
  function sharedMatches() {
    const query = QZ.fuzzy.query(pick.q || '');
    const inLevels = materials.filter(m => LEVELS.every(k => !pick[k] || m[k] === pick[k]));
    if (!query.length) return inLevels;
    return inLevels.map(m => [m, QZ.fuzzy.score(query, searchWords(m))]).filter(x => x[1] > 0)
      .sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }

  const side = (word, card, key) => `
    <p class="text-sm break-words"><b class="text-[10px] font-black uppercase tracking-wider text-slate-400">${word}</b><br>
      <span class="font-bold text-slate-800" style="white-space:pre-line">${esc(card[key] || '')}</span></p>
    ${QZ.card.shots(QZ.card.picsOf(card, key), card[`${key}_layout`])}`;

  const SHORT = { 'Bangla Version': 'BV', 'English Version': 'EV' };
  const twinChip = c => (c.twin_id ? `<span class="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-black text-indigo-700" data-twin-chip>↔ ${SHORT[c.version] || '?'} · twin ${SHORT[c.twin_version] || ''}</span>` : '');
  const cardHtml = c => `
    <article class="bg-white rounded-2xl border-2 border-slate-200 p-3 space-y-2" data-card="${c.id}">
      ${c.version || c.twin_id ? `<p class="flex flex-wrap items-center gap-2"><span class="text-[10px] font-black uppercase tracking-wider text-slate-400">${esc(c.version || 'No version')}</span>${twinChip(c)}</p>` : ''}
      <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div class="min-w-0">${side('Front', c, 'front')}</div>
        <div class="min-w-0 rounded-xl bg-indigo-50 p-2">${side('Back', c, 'back')}</div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs font-bold text-slate-500 break-words">${esc(c.mine ? 'Your card' : [c.by, c.by_class].filter(Boolean).join(' · '))}</p>
        <div class="flex gap-2">
          <button type="button" class="qz-btn qz-btn-plain" data-prevcard="${c.id}">${QZ.icon('eye', 'h-3.5 w-3.5')} Preview</button>
          ${!QZ.readOnly() && (c.mine || c.reviewing) ? `<button type="button" class="qz-btn qz-btn-plain" data-editcard="${c.id}">${QZ.icon('pencil', 'h-3.5 w-3.5')} Edit</button>` : ''}
          ${!QZ.readOnly() && (c.mine || c.reviewing || canSeeAll) ? `<button type="button" class="qz-btn qz-btn-plain" data-dropcard="${c.id}">${QZ.icon('eye-off', 'h-3.5 w-3.5')} Remove</button>` : ''}
        </div>
      </div>
    </article>`;

  // Bangla / English / Both: which version of a paired flashcard to list. Kept on the server for this teacher.
  function versionToggle() {
    const one = (value, label) => `<button type="button" data-vpref="${value}" aria-pressed="${(versionPref || '') === value}" class="min-h-[36px] px-3 rounded-lg text-xs font-black border-2 ${(versionPref || '') === value ? 'bg-indigo-700 border-indigo-700 text-white' : 'bg-white border-slate-200 text-slate-600'}">${label}</button>`;
    return `<span class="inline-flex items-center gap-1" role="group" aria-label="Flashcard version" data-vtoggle>${one('Bangla Version', 'BV')}${one('English Version', 'EV')}${one('', 'Both')}</span>`;
  }

  // ── Preview: flashcards the way a student sees them (tap the card to turn it) ──

  let lastFound = [];
  function previewCards(list, start) {
    const cards = list.slice();
    if (!cards.length) return;
    const listed = new Map(materials.map(m => [m.id, m]));
    let i = Math.min(Math.max(start || 0, 0), cards.length - 1);
    let turned = false;
    const box = QZ.modal({
      id: 'qzCardPreview', title: 'Flashcard preview', size: 'md',
      html: `
        <div class="flex items-center justify-between gap-2 mb-2">
          <p class="text-xs font-black text-slate-500 qz-num" data-pcount></p>
          <button type="button" class="qz-btn qz-btn-plain hidden" data-ptwin></button>
        </div>
        <p class="text-[11px] font-bold text-slate-400 mb-2 break-words" data-pmeta></p>
        <button type="button" data-pface class="w-full min-h-[240px] rounded-3xl border-2 p-5 text-left flex flex-col gap-3 transition-colors" style="touch-action:pan-y" aria-live="polite"></button>
        <p class="mt-2 text-center text-xs font-bold text-slate-400">Tap the card to turn it. Swipe left or right, or use the arrow keys, to move between cards.</p>`,
      footer: `<button type="button" class="qz-btn qz-btn-plain" data-pstep="-1">← Back</button>
        <button type="button" class="qz-btn qz-btn-primary" data-pturn>Turn</button>
        <button type="button" class="qz-btn qz-btn-plain" data-pstep="1">Next →</button>`,
      onClose: () => document.removeEventListener('keydown', keys),
    });
    const $ = sel => box.el.querySelector(sel);
    const paint = () => {
      const c = cards[i];
      const key = turned ? 'back' : 'front';
      const face = $('[data-pface]');
      face.className = `w-full min-h-[240px] rounded-3xl border-2 p-5 text-left flex flex-col gap-3 transition-colors ${turned ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-indigo-200'}`;
      face.innerHTML = `<span class="text-[10px] font-black uppercase tracking-wider ${turned ? 'text-emerald-600' : 'text-indigo-500'}">${turned ? 'Answer' : 'Question'}</span>
        <span class="text-xl font-black text-slate-800 break-words" style="white-space:pre-line">${esc(c[key] || '')}</span>
        ${QZ.card.shots(QZ.card.picsOf(c, key), c[`${key}_layout`])}`;
      $('[data-pcount]').textContent = `Card ${i + 1} of ${cards.length}`;
      $('[data-pmeta]').textContent = [c.subject, c.chapter, c.topic].filter(Boolean).join(' › ') + (c.version ? ` · ${c.version}` : '');
      const twin = c.twin_id ? listed.get(c.twin_id) : null;
      const tb = $('[data-ptwin]');
      tb.classList.toggle('hidden', !twin);
      if (twin) tb.textContent = `↔ Show ${SHORT[twin.version] || 'twin'}`;
      $('[data-pturn]').textContent = turned ? 'Show question' : 'Turn';
      QZ.icons();
    };
    const step = by => {
      const next = Math.min(cards.length - 1, Math.max(0, i + by));
      if (next === i) return;
      i = next; turned = false; paint();
      const face = $('[data-pface]');
      if (face.animate && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        face.animate([{ transform: `translateX(${by > 0 ? 48 : -48}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: 'ease-out' });
      }
    };
    // Swipe left for the next card, right for the one before.
    let from = null, swipedAt = 0;
    box.el.addEventListener('touchstart', e => { from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
    box.el.addEventListener('touchend', e => {
      if (!from) return;
      const dx = e.changedTouches[0].clientX - from.x, dy = e.changedTouches[0].clientY - from.y;
      from = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      swipedAt = Date.now();
      step(dx < 0 ? 1 : -1);
    }, { passive: true });
    function keys(e) {
      if (!document.getElementById('qzCardPreview') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
    }
    box.el.addEventListener('click', e => {
      if (Date.now() - swipedAt < 400) return;   // the end of a swipe is not a tap on the card
      if (e.target.closest('[data-pface], [data-pturn]')) { turned = !turned; paint(); return; }
      const st = e.target.closest('[data-pstep]');
      if (st) { step(Number(st.dataset.pstep)); return; }
      if (e.target.closest('[data-ptwin]')) {
        const twin = listed.get(cards[i].twin_id);
        if (twin) { cards[i] = twin; turned = false; paint(); }
      }
    });
    document.addEventListener('keydown', keys);
    paint();
  }

  // The filed list has one look per level: a dark bar for the class, a tinted header for the subject,
  // a small grey line for chapter and topic, and a file-type tile for each item.
  const CLASS_ORDER = ['play', 'nursery', 'kg', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const classRank = name => {
    const i = CLASS_ORDER.indexOf(String(name || '').trim().toLowerCase());
    return i < 0 ? CLASS_ORDER.length : i;
  };
  const SUBJECT_COLORS = ['#1d4ed8', '#a16207', '#047857', '#be123c', '#6d28d9', '#0e7490', '#c2410c', '#4d7c0f'];
  function subjectColor(name) {
    let h = 0;
    for (const ch of String(name || '').trim().toLowerCase()) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return SUBJECT_COLORS[h % SUBJECT_COLORS.length];
  }
  const classLabel = m => `Class ${m.class_name}${m.session ? ` (${m.session})` : ''}${m.version ? ` · ${m.version}` : ''}`;
  const FILED_CSS = `
    .qzf-class{margin-top:22px}
    .qzf-class:first-child{margin-top:6px}
    .qzf-classbar{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#1c2c5b;color:#fff;border-radius:10px;padding:10px 14px;font-size:15px;font-weight:800;line-height:1.3}
    .qzf-classbar small{font-size:11px;font-weight:700;color:#c7d2fe;white-space:nowrap}
    .qzf-subject{margin-top:10px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden}
    .qzf-subname{display:flex;align-items:center;gap:9px;padding:9px 14px;color:var(--qzf);background:#f8fafc;background:color-mix(in srgb,var(--qzf) 8%,#fff);border-bottom:1px solid #e2e8f0;font-size:13.5px;font-weight:900;line-height:1.3}
    .qzf-subname i{width:10px;height:10px;border-radius:3px;background:var(--qzf);flex:none}
    .qzf-subname small{margin-left:auto;font-size:11px;font-weight:700;color:#64748b;white-space:nowrap}
    .qzf-topic{display:flex;flex-wrap:wrap;gap:3px 14px;padding:11px 14px 3px;font-size:11.5px;color:#334155;font-weight:800;overflow-wrap:anywhere}
    .qzf-topic em{font-style:normal;font-weight:700;color:#94a3b8;margin-right:4px}
    .qzf-item+.qzf-topic,.qzf-cards+.qzf-topic{border-top:1px solid #eef2f7;margin-top:6px}
    .qzf-item{display:flex;align-items:center;flex-wrap:wrap;gap:10px 12px;padding:8px 14px}
    .qzf-kind{width:40px;height:40px;border-radius:9px;display:flex;align-items:center;justify-content:center;flex:none;font-size:10px;font-weight:900;letter-spacing:.04em}
    .qzf-kind[data-kind=pdf]{background:#fee2e2;color:#b91c1c}
    .qzf-kind[data-kind=video]{background:#e0e7ff;color:#3730a3}
    .qzf-kind[data-kind=youtube]{background:#dc2626;color:#fff}
    .qzf-kind[data-kind=link]{background:#cffafe;color:#0e7490}
    .qzf-name{min-width:0;flex:1 1 160px}
    .qzf-acts{display:flex;gap:8px;flex:none}
    .qzf-cards{display:grid;gap:8px;padding:6px 10px 10px}
    @media (max-width:767px){.qzf-acts{flex:1 1 100%}.qzf-acts>*{flex:1;justify-content:center}}
  `;
  function filedCss() {
    if (document.getElementById('qzf-css')) return;
    const st = document.createElement('style');
    st.id = 'qzf-css';
    st.textContent = FILED_CSS;
    document.head.appendChild(st);
  }
  const KIND_TILE = { pdf: 'PDF', video: '▶', youtube: '▶', link: '▶' };
  function materialRow(m) {
    const mayRemove = !QZ.readOnly() && (canSeeAll || String(m.teacher_id) === String(me));
    return `
      <article class="qzf-item">
        <span class="qzf-kind" data-kind="${esc(m.kind)}" aria-hidden="true">${KIND_TILE[m.kind] || ''}</span>
        <div class="qzf-name">
          <p class="font-black text-slate-800 text-sm break-words">${esc(m.title)}</p>
          <p class="text-xs font-bold text-slate-500 break-words">${kindName[m.kind]} · ${esc(m.owner_name)}${m.owner_type === 'student' ? ` · ${esc(m.owner_class)}` : ''}</p>
        </div>
        <div class="qzf-acts">${openLink(m)}
          ${mayRemove ? `<button type="button" class="qz-btn qz-btn-plain" data-drop-material="${m.id}">${QZ.icon('eye-off', 'h-3.5 w-3.5')} Remove</button>` : ''}
        </div>
      </article>`;
  }
  const topicLine = m => `<p class="qzf-topic"><span><em>Chapter</em>${esc(m.chapter)}</span><span><em>Topic</em>${esc(m.topic)}</span></p>`;
  const manyOf = n => `${n} ${view === 'cards' ? (n === 1 ? 'flashcard' : 'flashcards') : (n === 1 ? 'file' : 'files')}`;

  function filedHtml(found) {
    const order = found.map((m, i) => [m, i]).sort(([a, i], [b, j]) =>
      classRank(a.class_name) - classRank(b.class_name)
      || classLabel(a).localeCompare(classLabel(b))
      || String(a.subject).localeCompare(String(b.subject))
      || String(a.chapter).localeCompare(String(b.chapter), undefined, { numeric: true })
      || String(a.topic).localeCompare(String(b.topic), undefined, { numeric: true })
      || i - j);
    const classes = new Map();
    for (const [m] of order) {
      const c = classLabel(m);
      if (!classes.has(c)) classes.set(c, new Map());
      const subjects = classes.get(c);
      if (!subjects.has(m.subject)) subjects.set(m.subject, []);
      subjects.get(m.subject).push(m);
    }
    return [...classes].map(([label, subjects]) => {
      const count = [...subjects.values()].reduce((n, list) => n + list.length, 0);
      const body = [...subjects].map(([subject, list]) => {
        const topics = new Map();
        for (const m of list) {
          const key = `${m.chapter}\u0000${m.topic}`;
          if (!topics.has(key)) topics.set(key, []);
          topics.get(key).push(m);
        }
        const inner = [...topics.values()].map(rows => topicLine(rows[0]) + (view === 'cards'
          ? `<div class="qzf-cards">${rows.map(cardHtml).join('')}</div>`
          : rows.map(materialRow).join(''))).join('');
        return `<div class="qzf-subject" style="--qzf:${subjectColor(subject)}">
          <h4 class="qzf-subname"><i></i>${esc(subject)}<small>${manyOf(list.length)}</small></h4>${inner}</div>`;
      }).join('');
      return `<section class="qzf-class"><h3 class="qzf-classbar">${esc(label)}<small>${manyOf(count)}</small></h3>${body}</section>`;
    }).join('');
  }

  function sharedRows() {
    let found = sharedMatches();
    // One version only: a card whose twin is the chosen version steps aside
    if (view === 'cards' && versionPref) {
      const listed = new Set(materials.map(m => m.id));
      found = found.filter(c => !c.twin_id || !listed.has(c.twin_id) || QZ.versionOf(c.version) === versionPref || !QZ.versionOf(c.version));
    }
    lastFound = view === 'cards' ? found : [];
    const none = view === 'cards' ? (allCards ? 'No flashcards yet.' : 'You have not written a flashcard yet. Press New flashcard.') : 'No material yet. Add the first under My material.';
    if (!found.length) return `<div class="py-10 text-center text-sm font-bold text-slate-500">${materials.length ? 'Nothing matches.' : none}</div>`;
    filedCss();
    const previewAll = view === 'cards' ? `<div class="flex items-center justify-between gap-2"><p class="text-xs font-black text-slate-500 qz-num">${found.length} flashcard${found.length === 1 ? '' : 's'}${pick.q ? ' · best match first' : ''}</p><button type="button" class="qz-btn qz-btn-primary" data-prevall>${QZ.icon('play', 'h-3.5 w-3.5')} Preview as students see them</button></div>` : '';
    if (!QZ.fuzzy.query(pick.q || '').length) return `${previewAll}<div>${filedHtml(found)}</div>`;
    // Searching: best match first, so every result carries its own class, subject, chapter and topic
    return previewAll + found.map(m => `
      <div class="qzf-subject" style="--qzf:${subjectColor(m.subject)}">
        <h4 class="qzf-subname"><i></i>${esc(tags(m))}</h4>
        ${view === 'cards' ? `<div class="qzf-cards">${cardHtml(m)}</div>` : materialRow(m)}
      </div>`).join('');
  }

  function sharedHtml() {
    const selects = LEVELS.map((key, i) => {
      const pool = materials.filter(m => LEVELS.slice(0, i).every(k => !pick[k] || m[k] === pick[k]));
      const values = [...new Set(pool.map(m => m[key]))].sort((a, b) => a.localeCompare(b));
      return `<select data-pick="${key}" aria-label="${FIELD_NAMES[key]}" class="${field}"><option value="">${LEVEL_ALL[i]}</option>${values.map(v => `<option value="${esc(v)}" ${pick[key] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
    }).join('');
    return `
      <div class="grid grid-cols-2 md:grid-cols-4 gap-2">${selects}</div>
      <input type="search" data-search value="${esc(pick.q || '')}" placeholder="Search any word, ${view === 'cards' ? 'topic or writer' : 'title, topic or teacher'} (spelling slips are fine)" aria-label="Search" class="${field}">
      <div class="space-y-2" data-shared>${sharedRows()}</div>`;
  }

  function render(message) {
    const tab = (key, label) => `<button type="button" role="tab" aria-selected="${view === key}" data-view="${key}" class="qz-btn ${view === key ? 'qz-btn-primary' : 'qz-btn-plain'}">${label}</button>`;
    const empty = view === 'waiting' ? 'Nothing is waiting for you. Students send flashcards and material from their Study Zone.'
      : view === 'done' ? 'Nothing checked yet.' : 'You have not added any material yet. Upload a PDF or a short video, or paste a video link, for a class.';
    const filed = view === 'all' || view === 'cards';
    const rows = filed ? sharedHtml() : items.map(rowHtml).concat(materials.map(materialHtml)).join('');
    host.innerHTML = `
      <div class="qz-root max-w-4xl mx-auto space-y-3 pb-24" data-study>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap gap-2" role="tablist">${QZ.readOnly() ? `${tab('cards', 'Flashcards')}${tab('all', 'All material')}${tab('paths', 'Learning paths')}` : `${tab('waiting', 'Waiting')}${tab('done', 'Checked')}${tab('cards', 'Flashcards')}${tab('material', 'My material')}${tab('all', 'All material')}${tab('paths', 'Learning paths')}`}</div>
          ${view === 'cards' ? `${QZ.switchHtml('data-allcards', allCards, 'All flashcards')}${versionToggle()}` : canSeeAll && view !== 'all' && view !== 'paths' ? QZ.switchHtml('data-everyone', everyone, 'All teachers') : ''}
        </div>
        <div class="flex justify-end">${QZ.previewButton()}</div>
        ${view === 'paths' ? '<div data-paths></div>' : `${QZ.readOnly() ? '' : `<div class="grid grid-cols-1 md:grid-cols-2 gap-2">
          <button type="button" class="qz-btn qz-btn-go w-full" data-newcard>${QZ.icon('plus', 'h-3.5 w-3.5')} New flashcard</button>
          <button type="button" class="qz-btn qz-btn-plain w-full" data-cardimport>${QZ.icon('file-spreadsheet', 'h-3.5 w-3.5')} Flashcards from Excel</button>
          <button type="button" class="qz-btn qz-btn-plain w-full" data-cardnotebook>${QZ.icon('sparkles', 'h-3.5 w-3.5')} Flashcards from NotebookLM</button>
          <button type="button" class="qz-btn qz-btn-primary w-full" data-add>${QZ.icon('upload', 'h-3.5 w-3.5')} Upload study material</button>
        </div>`}
        ${message ? `<div class="py-12 text-center text-sm font-bold text-slate-500">${message}</div>`
    : rows || `<div class="py-12 text-center text-sm font-bold text-slate-500">${empty}</div>`}`}
      </div>`;
    QZ.icons();
    // the learning paths draw and handle themselves (qz-paths.js)
    if (view === 'paths') QZ.paths.mount(host.querySelector('[data-paths]'), api);
  }

  async function load() {
    const mine = ++seq;
    const target = host;
    items = [];
    materials = [];
    if (view === 'paths') { render(); return; }
    render('<span class="qz-spin"></span>');
    try {
      const filed = view === 'material' || view === 'all' || view === 'cards';
      const data = view === 'cards' ? await api('cards', { shared: allCards })
        : filed ? await api('materials', view === 'all' ? { shared: true } : { everyone }) : await api('list', { view, everyone });
      if (mine !== seq || !target.isConnected) return;
      if (filed) {
        materials = data.items;
        me = data.me;
        lists = { classes: data.classes, tags: data.tags };
        if (view === 'cards') versionPref = data.version_pref || null;
      } else {
        items = data.items;
        materials = data.materials || [];
      }
      // a video on another website is stored as a video marked 'link'
      materials.forEach(m => { if (m.kind === 'video' && m.vid === 'link') m.kind = 'link'; });
      canSeeAll = data.can_see_all;
      render();
    } catch (err) {
      if (mine !== seq || !target.isConnected) return;
      render(`${esc(err.message)}<br><button type="button" class="qz-btn qz-btn-plain mt-3" data-retry>Try again</button>`);
    }
    QZ.study.refreshBadge();
  }

  // ── Checking one item ─────────────────────────────────────────────────────

  const field = 'w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800 disabled:bg-slate-50 disabled:text-slate-500';
  const label = 'block text-[11px] font-black uppercase tracking-wider text-slate-400 mb-1';

  const area = (name, text, value, rows, locked) =>
    `<label class="block"><span class="${label}">${text}</span><textarea name="${name}" rows="${rows}" class="${field}" ${locked ? 'disabled' : ''}>${esc(value || '')}</textarea></label>`;

  // The pictures of one side of a card: descriptions, removing, adding (only where
  // allowed) and the arrangement. `state` is { pics: [{ url, note }], layout }.
  const sideState = (card, key) => ({
    pics: QZ.card.picsOf(card, key).map(p => ({ url: p.url, note: p.note || '' })),
    layout: QZ.card.layoutOf(card?.[`${key}_layout`]),
  });
  const cardPictures = states => ({
    front_pics: states.front.pics, front_layout: states.front.layout,
    back_pics: states.back.pics, back_layout: states.back.layout,
  });

  function pictureEditor(host, key, state, { add, locked, error }) {
    const max = QZ.card.PICTURES;
    let uploading = 0;
    let draft = ''; // a picture link being typed
    const preview = () => {
      const box = host.querySelector('[data-preview]');
      if (box) box.innerHTML = QZ.card.shots(state.pics, state.layout);
    };
    const draw = () => {
      if (locked) { host.innerHTML = QZ.card.shots(state.pics, state.layout); return; }
      host.innerHTML = `
        <div class="space-y-2">
          ${state.pics.map((p, i) => `
            <div class="rounded-xl border border-slate-200 p-2 flex items-start gap-2" data-row>
              <img src="${esc(p.url)}" alt="" class="fc-thumb">
              <div class="min-w-0 grow space-y-1">
                <input data-note="${i}" maxlength="200" value="${esc(p.note)}" class="${field}" placeholder="Describe this picture" aria-label="Description of picture ${i + 1}">
                <button type="button" class="qz-btn qz-btn-plain" data-unpicture="${i}">Remove picture</button>
              </div>
            </div>`).join('')}
          ${uploading ? '<span class="qz-spin"></span>' : ''}
          ${add && state.pics.length < max ? `<label class="qz-btn qz-btn-plain cursor-pointer">${QZ.icon('image-plus', 'h-3.5 w-3.5')} Add a picture (${state.pics.length} of ${max})
            <input type="file" accept="image/*" multiple class="sr-only" data-picture="${key}"></label>
          <div class="flex gap-2">
            <input type="url" data-link="${key}" value="${esc(draft)}" class="${field} grow min-w-0" placeholder="or paste a picture link (https://…)" aria-label="Picture link" inputmode="url" autocomplete="off">
            <button type="button" class="qz-btn qz-btn-plain shrink-0" data-addlink="${key}">Add link</button>
          </div>` : ''}
          ${state.pics.length > 1 ? `
            <div class="space-y-1">
              <span class="${label}">Arrangement of the pictures</span>
              <div class="fc-seg" role="radiogroup" aria-label="Arrangement of the pictures">${QZ.card.LAYOUTS.map(([value, word]) => `
                <label><input type="radio" name="${key}_layout" value="${value}" ${state.layout === value ? 'checked' : ''}><span>${word}</span></label>`).join('')}
              </div>
              <div class="fc-preview" data-preview></div>
            </div>` : ''}
        </div>`;
      preview();
      QZ.icons();
    };
    // A picture given as a web link: the server reads it, and the portal keeps its own copy.
    const addLink = async () => {
      const link = draft.trim();
      if (!link) return;
      error.textContent = '';
      if (state.pics.length + uploading >= max) { error.textContent = `Only ${max} pictures fit on each side.`; return; }
      if (!QZ.isPictureLink(link)) { error.textContent = 'A picture link must start with https://'; return; }
      draft = '';
      uploading++;
      draw();
      try { state.pics.push({ url: await QZ.pictureFromLink(link), note: '' }); } catch (err) { draft = link; error.textContent = err.message; }
      uploading--;
      draw();
    };
    host.addEventListener('input', e => {
      if (e.target.dataset.note !== undefined) state.pics[Number(e.target.dataset.note)].note = e.target.value;
      if (e.target.dataset.link !== undefined) draft = e.target.value;
    });
    host.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.dataset.link !== undefined) { e.preventDefault(); addLink(); }
    });
    host.addEventListener('click', e => {
      if (e.target.closest('[data-addlink]')) { addLink(); return; }
      const drop = e.target.closest('[data-unpicture]');
      if (!drop) return;
      state.pics.splice(Number(drop.dataset.unpicture), 1);
      draw();
    });
    host.addEventListener('change', async e => {
      if (e.target.type === 'radio') { state.layout = e.target.value; preview(); return; }
      if (e.target.dataset.note !== undefined) { preview(); return; }
      const files = [...(e.target.files || [])];
      if (!files.length) return;
      error.textContent = '';
      const take = files.slice(0, Math.max(0, max - state.pics.length - uploading));
      if (take.length < files.length) error.textContent = `Only ${max} pictures fit on each side.`;
      uploading += take.length;
      draw();
      for (const file of take) {
        try { state.pics.push({ url: await QZ.uploadImage(file), note: '' }); } catch (err) { error.textContent = err.message; }
        uploading--;
        draw();
      }
    });
    draw();
    return { busy: () => uploading > 0 };
  }

  function decisionHtml(part, status, allowed) {
    if (status !== 'pending' || !allowed) return `<p>${chip(part === 'card' ? 'Card' : 'Question', status)}</p>`;
    const option = (value, text) => `<label class="flex-1"><input type="radio" class="peer sr-only" name="${part}_decision" value="${value}">
      <span class="qz-btn qz-btn-plain w-full peer-checked:!bg-slate-800 peer-checked:!text-white peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500">${text}</span></label>`;
    return `<div class="flex gap-2" role="radiogroup" aria-label="Decision for the ${part}">${option('approve', 'Approve')}${option('return', 'Send back')}${option('reject', 'Reject')}</div>`;
  }

  function openItem(r) {
    const cardLocked = !toDecide(r, 'card');
    const qLocked = !toDecide(r, 'question');
    const open = !cardLocked || !qLocked;
    const options = r.question.options.map(o => `
      <div class="flex items-center gap-2">
        <input type="radio" name="correct" value="${esc(o.id)}" class="w-5 h-5 shrink-0 accent-emerald-600" ${r.question.correct.includes(o.id) ? 'checked' : ''} ${qLocked ? 'disabled' : ''} aria-label="Correct answer">
        <input type="text" data-option="${esc(o.id)}" value="${esc(o.text)}" class="${field}" ${qLocked ? 'disabled' : ''} aria-label="Choice">
      </div>`).join('');
    const box = QZ.modal({
      id: 'studyReviewModal',
      title: who(r),
      size: 'lg',
      html: `
        <form class="space-y-5" data-form>
          <p class="text-xs font-bold text-slate-500 break-words">${esc(tags(r))}</p>
          <section class="space-y-2">
            <h4 class="font-black text-slate-800 text-sm">Flashcard</h4>
            ${area('front', 'Front', r.card.front, 2, cardLocked)}<div data-slot="front"></div>
            ${area('back', 'Back', r.card.back, 3, cardLocked)}<div data-slot="back"></div>
            ${decisionHtml('card', r.card_status, may(r, 'card'))}
          </section>
          <section class="space-y-2">
            <h4 class="font-black text-slate-800 text-sm">Question <span class="font-bold text-slate-400">(goes to the shared question bank)</span></h4>
            ${area('text', 'Question', r.question.text, 2, qLocked)}
            <span class="${label}">Choices — mark the correct one</span>${options}
            ${area('explanation', 'Explanation (optional)', r.question.explanation, 2, qLocked)}
            ${decisionHtml('question', r.question_status, may(r, 'question'))}
          </section>
          ${open ? area('note', 'Note to the student (needed when sending back)', '', 2, false)
    : r.note ? `<p class="text-sm font-bold text-slate-600">Note: ${esc(r.note)}</p>` : ''}
          <p class="text-sm font-bold text-rose-600" role="alert" data-error></p>
        </form>`,
      footer: open ? '<button type="button" class="qz-btn qz-btn-go w-full md:w-auto" data-send>Send decision</button>' : '',
    });

    const form = box.body.querySelector('[data-form]');
    form.addEventListener('submit', e => e.preventDefault());
    const states = { front: sideState(r.card, 'front'), back: sideState(r.card, 'back') };
    ['front', 'back'].forEach(key => pictureEditor(form.querySelector(`[data-slot="${key}"]`), key, states[key],
      { add: false, locked: cardLocked, error: form.querySelector('[data-error]') }));
    const send = box.foot.querySelector('[data-send]');
    if (send) send.addEventListener('click', () => QZ.busy(send, async () => {
      const value = name => (form.elements[name] ? form.elements[name].value : '');
      const error = form.querySelector('[data-error]');
      error.textContent = '';
      const payload = { id: r.id, note: value('note'), card_decision: value('card_decision'), question_decision: value('question_decision') };
      if (!cardLocked) {
        payload.card = { front: value('front'), back: value('back'), ...cardPictures(states) };
      }
      if (!qLocked) {
        const correct = form.querySelector('input[name="correct"]:checked');
        payload.question = {
          text: value('text'), explanation: value('explanation'), correct: correct ? [correct.value] : [],
          options: [...form.querySelectorAll('[data-option]')].map(i => ({ id: i.dataset.option, text: i.value })),
        };
      }
      try {
        await api('review', payload);
        box.close();
        QZ.toast('Decision sent');
        load();
      } catch (err) {
        if (err.status === 409) { box.close(); QZ.fail(err); load(); return; }
        error.textContent = err.message;
        error.scrollIntoView({ block: 'nearest' });
      }
    }));
  }

  // ── Adding and checking material ──────────────────────────────────────────

  const FIELD_NAMES = { class_name: 'Class', subject: 'Subject', chapter: 'Chapter', topic: 'Topic' };

  const tagFields = (m, noTitle) => `
    ${noTitle ? '' : `<label class="block"><span class="${label}">Title</span><input name="title" class="${field}" maxlength="160" value="${esc(m.title || '')}"></label>`}
    <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
      ${Object.entries(FIELD_NAMES).map(([key, name]) => `<label class="block"><span class="${label}">${name}</span>
        <input name="${key}" class="${field}" maxlength="200" value="${esc(m[key] || '')}" ${key === 'subject' ? 'data-subject ' : ''}list="study-${key}" autocomplete="off"></label>`).join('')}
    </div>
    ${Object.keys(FIELD_NAMES).map((key, i) => `<datalist id="study-${key}">${[...new Set((key === 'class_name' ? lists.classes : lists.tags.map(t => t[i])))].map(v => `<option value="${esc(v)}"></option>`).join('')}</datalist>`).join('')}`;

  const formValues = form => Object.fromEntries(['title', ...Object.keys(FIELD_NAMES)].map(n => [n, form.elements[n].value]));

  function putFile(ticket, file, onProgress) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('PUT', ticket.upload_url);
      x.setRequestHeader('Content-Type', file.type || 'application/pdf');
      x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`Upload failed (${x.status}). Please try again.`)));
      x.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
      x.send(file);
    });
  }

  function addMaterial() {
    const box = QZ.modal({
      id: 'studyMaterialModal',
      title: 'Add material for a class',
      size: 'lg',
      html: `
        <form class="space-y-3" data-form>
          ${tagFields({})}
          <div data-session-box hidden></div>
          <label class="block"><span class="${label}">File: PDF up to 20 MB, video up to 25 MB (save slides as PDF)</span>
            <input name="file" type="file" accept="application/pdf,video/mp4,video/webm" class="${field}"></label>
          <label class="block"><span class="${label}">or a video link: YouTube, Google Drive, Facebook, Vimeo or any other website</span><input name="link" type="url" class="${field}" placeholder="https://…" autocomplete="off"></label>
          <p class="text-xs font-bold text-slate-500">For Google Drive, set the file to “Anyone with the link” first, or students cannot open it. Only YouTube and uploaded videos count students’ watching time.</p>
          <p class="text-sm font-bold text-rose-600" role="alert" data-error></p>
        </form>`,
      footer: '<button type="button" class="qz-btn qz-btn-go w-full md:w-auto" data-send>Add to the library</button>',
    });
    const form = box.body.querySelector('[data-form]');
    form.addEventListener('submit', e => e.preventDefault());
    // Which session of the class gets it, with the head count of each.
    let classes = [];
    const sessionBox = form.querySelector('[data-session-box]');
    const paintSessions = () => {
      const typed = QZ.norm(form.elements.class_name.value);
      const found = classes.find(c => QZ.norm(c.name) === typed);
      const chosen = form.elements.session?.value || '';
      sessionBox.hidden = !found || !found.sessions.length;
      if (sessionBox.hidden) { sessionBox.innerHTML = ''; return; }
      const students = n => `${n} student${n === 1 ? '' : 's'}`;
      const choices = [['', `All sessions · ${students(found.sections.reduce((n, s) => n + s.count, 0))}`]]
        .concat(found.sessions.map(s => [s, `${s} · ${students(found.session_counts[s])}`]));
      sessionBox.innerHTML = `<label class="block"><span class="${label}">Session</span><select name="session" class="${field}">${choices.map(([value, word]) => `<option value="${esc(value)}" ${value === chosen ? 'selected' : ''}>${esc(word)}</option>`).join('')}</select></label>`;
    };
    form.elements.class_name.addEventListener('input', paintSessions);
    QZ.api('get_audience_options').then(res => { classes = res.classes; paintSessions(); }).catch(() => {});
    const send = box.foot.querySelector('[data-send]');
    send.addEventListener('click', async () => {
      if (send.disabled) return;
      const error = form.querySelector('[data-error]');
      error.textContent = '';
      const payload = { ...formValues(form), link: form.elements.link.value, session: form.elements.session?.value || '' };
      const file = form.elements.file.files[0];
      const missing = Object.values(formValues(form)).some(v => !v.trim()) ? 'Fill in the title, class, subject, chapter and topic.'
        : !file && !payload.link.trim() ? 'Choose a file or paste a video link.' : '';
      if (missing) { error.textContent = missing; return; }
      send.disabled = true;
      send.textContent = 'Saving…';
      try {
        if (file) {
          const ticket = await api('upload_start', { mime: file.type, size: file.size });
          await putFile(ticket, file, done => { send.textContent = `Uploading ${Math.round(done * 100)}%`; });
          payload.file_url = ticket.url;
          payload.link = '';
        }
        await api('add_material', payload);
        box.close();
        QZ.toast('Added to the library');
        view = 'material';
        load();
      } catch (err) {
        error.textContent = err.message;
        send.disabled = false;
        send.textContent = 'Add to the library';
      }
    });
  }

  // ── Writing a flashcard ───────────────────────────────────────────────────

  // The Bangla / English twin of a card being edited: shown, or chosen from the cards that could be its twin.
  function twinHtml(card) {
    if (!card) return '';
    const mine = QZ.versionOf(card.version);
    if (card.twin_id) {
      const twin = materials.find(c => c.id === card.twin_id);
      return `<div class="rounded-2xl border border-indigo-200 bg-indigo-50 p-2.5 space-y-1" data-twinbox>
        <p class="${label}">Twin (${esc(card.twin_version || '')})</p>
        <p class="text-sm font-bold text-slate-700 break-words">${twin ? esc((twin.front || 'Picture card').slice(0, 120)) : `Card ${card.twin_id}`}</p>
        <button type="button" class="qz-btn qz-btn-plain" data-unlink>Unlink the twin</button></div>`;
    }
    if (!mine) return '<p class="text-xs font-bold text-slate-500" data-twinbox>Choose this card’s Version to pair it with its Bangla / English twin.</p>';
    const options = materials.filter(c => c.id !== card.id && !c.twin_id && QZ.versionOf(c.version) && QZ.versionOf(c.version) !== mine
      && QZ.norm(c.class_name) === QZ.norm(card.class_name) && QZ.norm(c.subject) === QZ.norm(card.subject) && (c.mine || c.reviewing));
    return `<div class="rounded-2xl border border-slate-200 p-2.5 space-y-1.5" data-twinbox>
      <p class="${label}">Pair with its ${mine === 'Bangla Version' ? 'English' : 'Bangla'} twin</p>
      ${options.length ? `<div class="flex gap-2"><select class="${field}" data-twinpick aria-label="Twin card"><option value="">Choose the twin card…</option>${options.map(c => `<option value="${c.id}">${esc((c.topic ? c.topic + ' · ' : '') + (c.front || 'Picture card').slice(0, 70))}</option>`).join('')}</select>
        <button type="button" class="qz-btn qz-btn-go" data-link>Link</button></div>`
        : '<p class="text-xs font-bold text-slate-500">No unpaired card of the other version in this class and subject. Import both together with a Pair code, or add the twin first.</p>'}</div>`;
  }

  function cardDialog(card, keepTags) {
    const old = card || keepTags || {};
    const states = { front: sideState(card, 'front'), back: sideState(card, 'back') };
    const sideFields = (key, word, hint) => `
      <div class="rounded-2xl border border-slate-200 p-2.5 space-y-2">
        <label class="block"><span class="${label}">${word}</span>
          <textarea name="${key}" rows="3" maxlength="${key === 'front' ? 600 : 1500}" class="${field}" placeholder="${hint}">${esc(card?.[key] || '')}</textarea></label>
        <div data-slot="${key}"></div>
      </div>`;
    const box = QZ.modal({
      id: 'studyCardModal',
      title: card ? 'Edit flashcard' : 'New flashcard',
      size: 'lg',
      html: `
        <form class="space-y-3" data-form>
          ${tagFields(old, true)}
          <label class="block"><span class="${label}">Version</span>${QZ.versionSelect('name="version"', old.version, 'Not set', field)}</label>
          ${twinHtml(card)}
          ${sideFields('front', 'Front', 'The question or the word')}
          ${sideFields('back', 'Back', 'The answer or the meaning')}
          <p class="text-xs font-bold text-slate-500">Students of this class see the card at once under Study Zone → Cards.</p>
          <p class="text-sm font-bold text-rose-600" role="alert" data-error></p>
        </form>`,
      footer: `<button type="button" class="qz-btn qz-btn-plain grow md:grow-0 md:mr-auto" data-previewnow>${QZ.icon('eye', 'h-3.5 w-3.5')} Preview</button>
        ${card ? '' : '<button type="button" class="qz-btn qz-btn-plain grow md:grow-0" data-send="more">Save and add another</button>'}
        <button type="button" class="qz-btn qz-btn-go grow md:grow-0" data-send="one">Save card</button>`,
    });
    const form = box.body.querySelector('[data-form]');
    const error = form.querySelector('[data-error]');
    form.addEventListener('submit', e => e.preventDefault());
    const editors = ['front', 'back'].map(key => pictureEditor(form.querySelector(`[data-slot="${key}"]`), key, states[key], { add: true, error }));

    form.addEventListener('click', e => {
      const link = e.target.closest('[data-link]'), unlink = e.target.closest('[data-unlink]');
      if (!link && !unlink) return;
      QZ.busy(link || unlink, async () => {
        error.textContent = '';
        try {
          if (unlink) await api('unlink_card', { id: card.id });
          else {
            const other = Number(form.querySelector('[data-twinpick]').value) || 0;
            if (!other) { error.textContent = 'Choose the twin card.'; return; }
            await api('link_cards', { a: card.id, b: other });
          }
        } catch (err) { error.textContent = err.message; return; }
        box.close();
        QZ.toast(unlink ? 'Unlinked' : 'Linked as a pair');
        await load();
      });
    });

    box.foot.addEventListener('click', e => {
      if (e.target.closest('[data-previewnow]')) {   // the card as typed so far, before it is saved
        const value = name => (form.querySelector(`[name="${name}"]`)?.value || '').trim();
        previewCards([{ id: card ? card.id : 0, front: value('front'), back: value('back'), version: value('version'), subject: value('subject'), chapter: value('chapter'), topic: value('topic'), ...cardPictures(states) }], 0);
        return;
      }
      const send = e.target.closest('[data-send]');
      if (!send) return;
      QZ.busy(send, async () => {
        error.textContent = '';
        const value = name => form.elements[name].value;
        const tagValues = Object.fromEntries(Object.keys(FIELD_NAMES).map(k => [k, value(k)]));
        if (editors.some(e => e.busy())) { error.textContent = 'A picture is still uploading.'; return; }
        if (Object.values(tagValues).some(v => !v.trim())) { error.textContent = 'Fill in the class, subject, chapter and topic.'; return; }
        tagValues.version = value('version');
        try {
          await api('save_card', { id: card?.id, ...tagValues, front: value('front'), back: value('back'), ...cardPictures(states) });
        } catch (err) { error.textContent = err.message; return; }
        box.close();
        QZ.toast(card ? 'Card saved' : 'Card published');
        view = 'cards';
        await load();
        if (send.dataset.send === 'more') cardDialog(null, tagValues);
      });
    });
  }

  function checkMaterial(m) {
    const box = QZ.modal({
      id: 'studyMaterialModal',
      title: `${m.owner_name} · ${m.owner_class}`,
      size: 'lg',
      html: `
        <form class="space-y-3" data-form>
          <p>${openLink(m)}</p>
          <p class="text-xs font-bold text-slate-500">Open it and look through ${isFile(m) ? 'the file' : 'the video'} before approving.</p>
          ${tagFields(m)}
          <label class="block"><span class="${label}">Note to the student (optional)</span><textarea name="note" rows="2" class="${field}"></textarea></label>
          <p class="text-sm font-bold text-rose-600" role="alert" data-error></p>
        </form>`,
      footer: `<button type="button" class="qz-btn qz-btn-plain grow md:grow-0" data-decide="reject">Reject</button>
        <button type="button" class="qz-btn qz-btn-go grow md:grow-0" data-decide="approve">Approve</button>`,
    });
    const form = box.body.querySelector('[data-form]');
    form.addEventListener('submit', e => e.preventDefault());
    box.foot.querySelectorAll('[data-decide]').forEach(button => button.addEventListener('click', () => QZ.busy(button, async () => {
      try {
        await api('review_material', { id: m.id, decision: button.dataset.decide, note: form.elements.note.value, ...formValues(form) });
        box.close();
        QZ.toast('Decision sent');
        load();
      } catch (err) {
        if (err.status === 409) { box.close(); QZ.fail(err); load(); return; }
        form.querySelector('[data-error]').textContent = err.message;
      }
    })));
  }

  // The class, subject, chapter and topic suggestions for the dialogs.
  const needLists = () => (lists.classes.length ? Promise.resolve()
    : api('materials', {}).then(d => { lists = { classes: d.classes, tags: d.tags }; }).catch(() => {}));

  async function onClick(e) {
    const t = e.target.closest('[data-view], [data-open], [data-remove], [data-retry], [data-add], [data-check], [data-drop-material], [data-newcard], [data-cardimport], [data-cardnotebook], [data-prevcard], [data-prevall], [data-editcard], [data-dropcard], [data-opened], [data-vpref]');
    if (!t) return;
    if (t.hasAttribute('data-vpref')) {
      const value = t.dataset.vpref;
      versionPref = value || null;
      render();
      api('set_version', { version: value }).catch(err => QZ.fail(err));
      return;
    }
    if (t.dataset.opened) { api('opened_material', { id: Number(t.dataset.opened) }).catch(() => {}); return; }   // the link still opens
    if (t.dataset.view) { view = t.dataset.view; pick = {}; load(); return; }
    if (t.hasAttribute('data-newcard')) { await needLists(); cardDialog(null); return; }
    if (t.hasAttribute('data-cardimport') || t.hasAttribute('data-cardnotebook')) {
      const source = t.hasAttribute('data-cardnotebook') ? 'notebook' : 'excel';
      QZ.busy(t, () => QZ.cardImport.open({ api, source, done: () => { view = 'cards'; load(); } }).catch(QZ.fail));
      return;
    }
    if (t.dataset.prevcard) {
      const at = lastFound.findIndex(c => c.id === Number(t.dataset.prevcard));
      if (at >= 0) previewCards(lastFound, at);
      return;
    }
    if (t.hasAttribute('data-prevall')) { previewCards(lastFound, 0); return; }
    if (t.dataset.editcard) {
      const card = materials.find(c => c.id === Number(t.dataset.editcard));
      if (card) cardDialog(card);
      return;
    }
    if (t.dataset.dropcard) {
      if (!await QZ.confirm('Remove this flashcard from the students?')) return;
      try {
        await api('remove_card', { id: Number(t.dataset.dropcard) });
        QZ.toast('Card removed');
      } catch (err) { QZ.fail(err); }
      load();
      return;
    }
    if (t.hasAttribute('data-retry')) { load(); return; }
    if (t.hasAttribute('data-add')) { await needLists(); addMaterial(); return; }
    if (t.dataset.check || t.dataset.dropMaterial) {
      const m = materials.find(x => x.id === Number(t.dataset.check || t.dataset.dropMaterial));
      if (!m) return;
      if (t.dataset.check) {
        await needLists();
        checkMaterial(m);
        return;
      }
      if (!await QZ.confirm('Remove this from the students’ library?')) return;
      try {
        await api('remove_material', { id: m.id });
        QZ.toast('Removed');
      } catch (err) { QZ.fail(err); }
      load();
      return;
    }
    const row = items.find(r => r.id === Number(t.dataset.open || t.dataset.remove));
    if (!row) return;
    if (t.dataset.open) { openItem(row); return; }
    if (!await QZ.confirm('Remove this card from the students? XP already given stays.')) return;
    try {
      await api('remove_card', { id: row.id });
      QZ.toast('Card removed');
    } catch (err) { QZ.fail(err); }
    load();
  }

  function onChange(e) {
    if (e.target.matches('[data-everyone]')) { everyone = e.target.checked; load(); }
    if (e.target.matches('[data-allcards]')) { allCards = e.target.checked; load(); }
    if (e.target.matches('[data-pick]')) {
      const level = LEVELS.indexOf(e.target.dataset.pick);
      pick[e.target.dataset.pick] = e.target.value;
      LEVELS.slice(level + 1).forEach(k => { pick[k] = ''; });   // narrower choices start again
      render();
      host.querySelector(`[data-pick="${LEVELS[level]}"]`)?.focus();
    }
  }

  QZ.study = {
    mount(container, start) {
      QZ.injectStyle();
      if (host !== container) {
        host = container;
        container.classList.add('qz-page');
        container.addEventListener('click', e => { if (e.target.closest('.qz-root[data-study]')) onClick(e); });
        container.addEventListener('change', e => { if (e.target.closest('.qz-root[data-study]')) onChange(e); });
        container.addEventListener('input', e => {
          if (!e.target.matches('.qz-root[data-study] [data-search]')) return;
          pick.q = e.target.value;
          container.querySelector('[data-shared]').innerHTML = sharedRows();   // the box keeps its focus
          QZ.icons();
        });
      }
      view = start || 'waiting';
      if (QZ.readOnly()) { allCards = true; everyone = true; if (!['cards', 'all', 'paths'].includes(view)) view = 'all'; }   // the Principal looks at everyone's, changes nothing
      pick = {};
      load();
    },
    // The number beside the menu item (kept by app.js).
    refreshBadge() { if (window._studyBadge) window._studyBadge(); },
  };
})();
