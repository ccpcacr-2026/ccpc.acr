// Student Reviews: check the flashcards and questions students send in.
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
  let canSeeAll = false;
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
  const tags = r => [`Class ${r.class_name}`, r.subject, r.chapter, r.topic].join(' › ');

  function rowHtml(r) {
    const open = r.card_status === 'pending' || r.question_status === 'pending';
    return `
      <article class="bg-white rounded-3xl border-2 border-slate-200 p-3 md:p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div class="min-w-0 grow">
          <p class="text-[11px] font-bold text-slate-400 break-words">${esc(tags(r))}</p>
          <p class="font-black text-slate-800 text-sm break-words">${esc(r.card.front || 'Picture card')}</p>
          <p class="text-xs font-bold text-slate-500 break-words">${esc(who(r))} · ${esc(QZ.fmtDateTime(r.submitted_at))}${everyone ? ` · for ${esc(r.teacher_name)}` : ''}</p>
          <p class="flex flex-wrap gap-1 mt-1">${chip('Card', r.card_status)}${chip('Question', r.question_status)}</p>
        </div>
        <div class="flex gap-2 md:shrink-0">
          ${open ? `<button type="button" class="qz-btn qz-btn-primary grow md:grow-0" data-open="${r.id}">${QZ.icon('check-check', 'h-3.5 w-3.5')} Check</button>`
    : `<button type="button" class="qz-btn qz-btn-plain grow md:grow-0" data-open="${r.id}">${QZ.icon('eye', 'h-3.5 w-3.5')} View</button>`}
          ${r.card_status === 'approved' ? `<button type="button" class="qz-btn qz-btn-plain" data-remove="${r.id}">${QZ.icon('eye-off', 'h-3.5 w-3.5')} Remove card</button>` : ''}
        </div>
      </article>`;
  }

  function render(message) {
    const tab = (key, label) => `<button type="button" role="tab" aria-selected="${view === key}" data-view="${key}" class="qz-btn ${view === key ? 'qz-btn-primary' : 'qz-btn-plain'}">${label}</button>`;
    const empty = view === 'waiting' ? 'Nothing is waiting for you. Students send flashcards from their Study Zone.' : 'Nothing checked yet.';
    host.innerHTML = `
      <div class="qz-root max-w-4xl mx-auto space-y-3 pb-24" data-study>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex gap-2" role="tablist">${tab('waiting', 'Waiting')}${tab('done', 'Checked')}</div>
          ${canSeeAll ? QZ.switchHtml('data-everyone', everyone, 'All teachers') : ''}
        </div>
        ${message ? `<div class="py-12 text-center text-sm font-bold text-slate-500">${message}</div>`
    : items.length ? items.map(rowHtml).join('') : `<div class="py-12 text-center text-sm font-bold text-slate-500">${empty}</div>`}
      </div>`;
    QZ.icons();
  }

  async function load() {
    const mine = ++seq;
    const target = host;
    items = [];
    render('<span class="qz-spin"></span>');
    try {
      const data = await api('list', { view, everyone });
      if (mine !== seq || !target.isConnected) return;
      items = data.items;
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

  const picture = (name, url, locked) => (url ? `
    <div data-pic="${name}" class="flex items-center gap-2">
      <img src="${esc(url)}" alt="" class="max-h-32 rounded-xl border border-slate-200">
      ${locked ? '' : `<button type="button" class="qz-btn qz-btn-plain" data-drop="${name}">Remove picture</button>`}
    </div>` : '');

  function decisionHtml(part, status) {
    if (status !== 'pending') return `<p>${chip(part === 'card' ? 'Card' : 'Question', status)}</p>`;
    const option = (value, text) => `<label class="flex-1"><input type="radio" class="peer sr-only" name="${part}_decision" value="${value}">
      <span class="qz-btn qz-btn-plain w-full peer-checked:!bg-slate-800 peer-checked:!text-white peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500">${text}</span></label>`;
    return `<div class="flex gap-2" role="radiogroup" aria-label="Decision for the ${part}">${option('approve', 'Approve')}${option('return', 'Send back')}${option('reject', 'Reject')}</div>`;
  }

  function openItem(r) {
    const cardLocked = r.card_status !== 'pending';
    const qLocked = r.question_status !== 'pending';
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
            ${area('front', 'Front', r.card.front, 2, cardLocked)}${picture('front_image', r.card.front_image, cardLocked)}
            ${area('back', 'Back', r.card.back, 3, cardLocked)}${picture('back_image', r.card.back_image, cardLocked)}
            ${decisionHtml('card', r.card_status)}
          </section>
          <section class="space-y-2">
            <h4 class="font-black text-slate-800 text-sm">Question <span class="font-bold text-slate-400">(goes to the shared question bank)</span></h4>
            ${area('text', 'Question', r.question.text, 2, qLocked)}
            <span class="${label}">Choices — mark the correct one</span>${options}
            ${area('explanation', 'Explanation (optional)', r.question.explanation, 2, qLocked)}
            ${decisionHtml('question', r.question_status)}
          </section>
          ${open ? area('note', 'Note to the student (needed when sending back)', '', 2, false)
    : r.note ? `<p class="text-sm font-bold text-slate-600">Note: ${esc(r.note)}</p>` : ''}
          <p class="text-sm font-bold text-rose-600" role="alert" data-error></p>
        </form>`,
      footer: open ? '<button type="button" class="qz-btn qz-btn-go w-full md:w-auto" data-send>Send decision</button>' : '',
    });

    const form = box.body.querySelector('[data-form]');
    form.addEventListener('submit', e => e.preventDefault());
    form.addEventListener('click', e => {
      const drop = e.target.closest('[data-drop]');
      if (drop) drop.closest('[data-pic]').remove();
    });
    const send = box.foot.querySelector('[data-send]');
    if (send) send.addEventListener('click', () => QZ.busy(send, async () => {
      const value = name => (form.elements[name] ? form.elements[name].value : '');
      const error = form.querySelector('[data-error]');
      error.textContent = '';
      const payload = { id: r.id, note: value('note'), card_decision: value('card_decision'), question_decision: value('question_decision') };
      if (!cardLocked) {
        payload.card = {
          front: value('front'), back: value('back'),
          front_image: !!form.querySelector('[data-pic="front_image"]'),
          back_image: !!form.querySelector('[data-pic="back_image"]'),
        };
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

  async function onClick(e) {
    const t = e.target.closest('[data-view], [data-open], [data-remove], [data-retry]');
    if (!t) return;
    if (t.dataset.view) { view = t.dataset.view; load(); return; }
    if (t.hasAttribute('data-retry')) { load(); return; }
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
  }

  QZ.study = {
    mount(container) {
      QZ.injectStyle();
      if (host !== container) {
        host = container;
        container.addEventListener('click', e => { if (e.target.closest('.qz-root[data-study]')) onClick(e); });
        container.addEventListener('change', e => { if (e.target.closest('.qz-root[data-study]')) onChange(e); });
      }
      view = 'waiting';
      load();
    },
    // The number beside the menu item (kept by app.js).
    refreshBadge() { if (window._studyBadge) window._studyBadge(); },
  };
})();
