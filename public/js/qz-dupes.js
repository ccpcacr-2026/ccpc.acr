// Question Bank: find questions that are the same or nearly the same.
// Needs qz-common.js and qz-bank.js (for QZ.questionBody). Plain script.
(function () {
  'use strict';
  const QZ = window.QZ;

  // ── Matching ──────────────────────────────────────────────────────────────
  // How alike two questions are = the share of three-letter pieces they have in
  // common (works for Bangla and English, and survives typing slips). Capitals,
  // spacing and sentence punctuation are ignored; digits and signs are not.

  const plain = value => String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d))
    .replace(/[​-‍﻿]/g, '')
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/[?!;"'`“”‘’।॥…_]/g, ' ')
    .replace(/(?<!\d)[.,:]|[.,:](?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const pieces = text => {
    const c = Array.from(` ${text} `);
    const out = new Set();
    for (let i = 0; i + 3 <= c.length; i++) out.add(c[i] + c[i + 1] + c[i + 2]);
    return out;
  };

  const picture = q => String(q.image || '') + '|' + (q.media ? JSON.stringify(q.media) : '');
  const optionTexts = q => (q.options || []).map(o => plain(o.text) || String(o.image || '')).sort();
  const rightTexts = q => (q.options || []).filter(o => (q.correct || []).includes(o.id)).map(o => plain(o.text) || String(o.image || '')).sort().join('|');
  const numbers = q => ([plain(q.text), ...optionTexts(q).map(plain)].join(' ').match(/\d+(?:\.\d+)?/g) || []).sort().join(' ');

  // What is worth a second look before two matching questions are called one.
  function differences(a, b) {
    const out = [];
    if (numbers(a) !== numbers(b)) out.push('Numbers differ');
    if (rightTexts(a) !== rightTexts(b)) out.push('Correct answer differs');
    if (picture(a) !== picture(b)) out.push('Picture or video differs');
    if (plain(a.class_name) !== plain(b.class_name) || plain(a.subject) !== plain(b.subject)) out.push('Different class or subject');
    return out;
  }

  // Pairs at or above `min` (0.5 to 1). For each question, the pieces it shares
  // with every earlier one are counted from a list of who has which piece, so
  // nothing is missed and a few thousand questions take a second or two.
  function pairs(docs, min) {
    const found = docs.map(() => new Map());
    const link = (i, j, score) => { found[i].set(j, score); found[j].set(i, score); };
    const holders = new Map();      // block + piece -> questions that have it
    const wordless = new Map();     // picture questions: only an exact match counts
    const both = new Int32Array(docs.length);
    const size = Int32Array.from(docs, d => (d.set ? d.set.size : 0));
    const met = [];
    docs.forEach((d, i) => {
      if (!d.set) {
        const key = d.block + '\u0001' + d.key;
        const list = wordless.get(key);
        if (list) { list.forEach(j => link(i, j, 1)); list.push(i); } else wordless.set(key, [i]);
        return;
      }
      met.length = 0;
      d.set.forEach(piece => {
        const key = d.block + '\u0001' + piece;
        const list = holders.get(key);
        if (!list) { holders.set(key, [i]); return; }
        for (let k = 0; k < list.length; k++) {
          const j = list[k];
          if (both[j]++ === 0) met.push(j);
        }
        list.push(i);
      });
      for (let k = 0; k < met.length; k++) {
        const j = met[k];
        const score = (2 * both[j]) / (size[i] + size[j]);
        if (score >= min - 1e-9) link(i, j, score);
        both[j] = 0;
      }
    });
    return found;
  }

  // Groups of likely copies. The first of a group is the one most worth keeping
  // (most used, then oldest); every other member matches it by `min` or more.
  function find(questions, { min = 0.85, sameSubject = true, withOptions = true } = {}) {
    const order = [...questions].sort((a, b) => (b.used_count || 0) - (a.used_count || 0) ||
      String(a.created_at || '').localeCompare(String(b.created_at || '')) || a.id - b.id);
    const docs = order.map(q => {
      const stem = plain(q.text);
      const options = withOptions ? optionTexts(q).join(' / ') : '';
      const block = sameSubject ? plain(q.class_name) + '|' + plain(q.subject) : '';
      if (!stem) return { block, set: null, key: 'p' + picture(q) + '/' + options };
      return { block, set: pieces(options ? `${stem} / ${options}` : stem) };
    });
    const found = pairs(docs, min);
    const taken = new Set();
    const groups = [];
    order.forEach((first, i) => {
      if (taken.has(i)) return;
      const near = [...found[i]].filter(([j]) => !taken.has(j)).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      if (!near.length) return;
      taken.add(i);
      groups.push({
        first,
        others: near.map(([j, score]) => {
          taken.add(j);
          // never shows 100% unless nothing but punctuation and spacing differs
          return { q: order[j], percent: score >= 1 - 1e-9 ? 100 : Math.min(99, Math.round(score * 100)), differs: differences(first, order[j]) };
        }),
      });
    });
    return groups.sort((a, b) => b.others[0].percent - a.others[0].percent || a.first.id - b.first.id);
  }

  // ── The window ────────────────────────────────────────────────────────────

  const SHOW = 30;

  function open({ isAdmin, canSeeAll, canReview, onChange }) {
    const esc = QZ.esc;
    const S = { min: 85, scope: 'mine', sameSubject: true, withOptions: true, rows: null, groups: [], picked: new Set(), shown: SHOW, token: 0 };
    const scopes = [['mine', 'My questions'], ['shared', 'Mine and shared ones'], ...(canReview ? [['review', 'Classes I review']] : []), ...(canSeeAll ? [['all', 'All teachers']] : [])];
    const modal = QZ.modal({
      id: 'qzDupesModal', title: 'Find duplicate questions', size: 'xl',
      html: `
        <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3 space-y-3" data-controls>
          <div>
            <label for="qzDupesMin" class="flex items-baseline justify-between text-xs font-black text-slate-600">
              <span>Show questions that match at least</span><b class="text-lg text-indigo-700" data-percent>${S.min}%</b>
            </label>
            <input id="qzDupesMin" type="range" min="50" max="100" step="1" value="${S.min}" class="w-full accent-indigo-600" style="min-height:44px">
            <div class="flex justify-between text-[11px] font-bold text-slate-400"><span>50% · loosely alike</span><span>100% · same wording</span></div>
          </div>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <select class="qz-input !w-auto" data-scope aria-label="Look in">${scopes.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
            ${QZ.switchHtml('data-same', true, 'Same class and subject only')}
            ${QZ.switchHtml('data-options', true, 'Compare the options too')}
          </div>
        </div>
        <div class="mt-3" data-result aria-live="polite"></div>`,
      footer: `<span class="mr-auto self-center text-xs font-bold text-slate-500" data-count></span>
        <button type="button" class="qz-btn qz-btn-plain" data-exact>Tick exact copies</button>
        <button type="button" class="qz-btn qz-btn-danger disabled:opacity-40" data-archive disabled>${QZ.icon('archive', 'h-3.5 w-3.5')} Archive ticked</button>`,
    });
    const $ = sel => modal.el.querySelector(sel);
    const result = $('[data-result]');
    const mayRemove = q => q.mine || isAdmin || !!q.may_archive;
    const message = (text, extra) => { result.innerHTML = `<div class="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm font-bold text-slate-500">${text}${extra || ''}</div>`; };

    function card(q, head, group) {
      return `
        <article class="min-w-0 rounded-2xl border-2 ${S.picked.has(q.id) ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'} p-3" data-q="${q.id}">
          <div class="flex flex-wrap items-center gap-1.5 mb-2">
            ${head}
            <span class="qz-chip bg-indigo-50 text-indigo-700">${esc(q.class_name)} · ${esc(q.subject)}</span>
            <span class="qz-chip bg-sky-50 text-sky-700">${esc(q.chapter)}</span>
            <span class="qz-chip bg-slate-100 text-slate-500">${q.mine ? 'Yours' : `by ${esc(q.created_by_name)}`}</span>
            ${q.used_count ? `<span class="qz-chip bg-slate-100 text-slate-500">Used ${q.used_count}×</span>` : ''}
          </div>
          ${QZ.questionBody(q, { noExplain: true })}
          ${mayRemove(q)
            ? `<label class="mt-2 flex items-center gap-2 min-h-[44px] cursor-pointer text-xs font-black text-slate-600"><input type="checkbox" class="w-5 h-5 accent-red-600" data-pick="${q.id}" data-group="${group}" ${S.picked.has(q.id) ? 'checked' : ''}> Archive this one</label>`
            : '<p class="mt-2 text-xs font-bold text-slate-400">Only its owner can archive this one.</p>'}
        </article>`;
    }

    function draw() {
      const extra = S.groups.reduce((n, g) => n + g.others.length, 0);
      if (!S.rows.length) message('There are no questions to compare here yet.');
      else if (!S.groups.length) message(`No questions out of ${S.rows.length} match by ${S.min}% or more.`, S.min > 50 ? '<br>Move the slider left to look for looser matches.' : '');
      else {
        result.innerHTML = `
          <p class="text-sm font-black text-slate-700 mb-2" data-summary>${S.groups.length} group${S.groups.length > 1 ? 's' : ''} · ${extra} possible extra cop${extra > 1 ? 'ies' : 'y'} among ${S.rows.length} questions</p>
          <div class="space-y-4">${S.groups.slice(0, S.shown).map((g, i) => `
            <section class="rounded-3xl bg-slate-50 border border-slate-200 p-2 md:p-3" data-group-box>
              <h4 class="text-xs font-black text-slate-500 uppercase tracking-wide mb-2">Group ${i + 1}</h4>
              <div class="grid gap-2 md:grid-cols-2 items-start">
                ${card(g.first, '<span class="qz-chip bg-emerald-100 text-emerald-800">Compare with this</span>', i)}
                ${g.others.map(o => card(o.q, `<span class="qz-chip ${o.percent === 100 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}" data-match>${o.percent}% match</span>${o.differs.map(d => `<span class="qz-chip bg-orange-50 text-orange-700">⚠ ${d}</span>`).join('')}`, i)).join('')}
              </div>
            </section>`).join('')}</div>
          ${S.groups.length > S.shown ? `<div class="text-center mt-3"><button type="button" class="qz-btn qz-btn-plain" data-more>Show ${Math.min(SHOW, S.groups.length - S.shown)} more groups</button></div>` : ''}`;
      }
      count();
    }

    function count() {
      $('[data-count]').textContent = S.picked.size ? `${S.picked.size} ticked` : '';
      $('[data-archive]').disabled = !S.picked.size;
      $('[data-exact]').classList.toggle('hidden', !S.groups.some(g => g.others.some(o => o.percent === 100 && !o.differs.length && mayRemove(o.q))));
    }

    function match() {
      if (!S.rows) return;
      const token = ++S.token;
      message('<span class="qz-spin"></span> Comparing…');
      setTimeout(() => {
        if (token !== S.token || !modal.el.isConnected) return;
        S.groups = find(S.rows, { min: S.min / 100, sameSubject: S.sameSubject, withOptions: S.withOptions });
        // a tick is kept only while its question is still on the list
        const listed = new Set(S.groups.flatMap(g => [g.first.id, ...g.others.map(o => o.q.id)]));
        [...S.picked].forEach(id => { if (!listed.has(id)) S.picked.delete(id); });
        S.shown = SHOW;
        draw();
      }, 30);
    }

    async function load() {
      const token = ++S.token;
      S.rows = null;
      S.groups = [];
      S.picked.clear();
      count();
      message('<span class="qz-spin"></span> Reading questions…');
      try {
        const res = await QZ.api('scan_bank_duplicates', { scope: S.scope });
        if (token !== S.token) return;
        S.rows = res.questions;
        match();
      } catch (err) {
        if (token === S.token) message(esc(err.message), ' <button type="button" class="underline" data-retry>Try again</button>');
      }
    }

    $('#qzDupesMin').addEventListener('input', e => { $('[data-percent]').textContent = `${e.target.value}%`; });
    modal.el.addEventListener('change', e => {
      const t = e.target;
      if (t.id === 'qzDupesMin') { S.min = Number(t.value); match(); }
      else if (t.hasAttribute('data-scope')) { S.scope = t.value; load(); }
      else if (t.hasAttribute('data-same')) { S.sameSubject = t.checked; match(); }
      else if (t.hasAttribute('data-options')) { S.withOptions = t.checked; match(); }
      else if (t.dataset.pick) {
        const id = Number(t.dataset.pick);
        if (t.checked) S.picked.add(id); else S.picked.delete(id);
        const box = t.closest('[data-q]');
        box.classList.toggle('border-red-300', t.checked);
        box.classList.toggle('bg-red-50', t.checked);
        box.classList.toggle('border-slate-200', !t.checked);
        box.classList.toggle('bg-white', !t.checked);
        count();
      }
    });
    modal.el.addEventListener('click', async e => {
      if (e.target.closest('[data-retry]')) load();
      else if (e.target.closest('[data-more]')) { S.shown += SHOW; draw(); }
      else if (e.target.closest('[data-exact]')) {
        S.groups.forEach(g => g.others.forEach(o => { if (o.percent === 100 && !o.differs.length && mayRemove(o.q)) S.picked.add(o.q.id); }));
        draw();
      } else if (e.target.closest('[data-archive]') && S.picked.size) {
        const button = e.target.closest('[data-archive]');
        const emptied = S.groups.filter(g => [g.first, ...g.others.map(o => o.q)].every(q => S.picked.has(q.id))).length;
        const ids = [...S.picked];
        const text = `Archive ${ids.length} question${ids.length > 1 ? 's' : ''}? They stay in quizzes that already use them and can be restored.` +
          (emptied ? ` In ${emptied} group${emptied > 1 ? 's' : ''} you ticked every copy, so none will remain.` : '');
        if (!(await QZ.confirm(text))) return;
        QZ.busy(button, async () => {
          try {
            let done = 0, skipped = 0;
            for (let i = 0; i < ids.length; i += 500) {
              const res = await QZ.api('archive_bank_questions', { ids: ids.slice(i, i + 500), archived: true });
              done += res.updated;
              skipped += res.skipped;
            }
            QZ.toast(`${done} question${done === 1 ? '' : 's'} archived.${skipped ? ` ${skipped} skipped (not yours).` : ''}`);
            if (onChange) onChange();
            await load();
          } catch (err) {
            QZ.fail(err);
          }
        }).then(count);
      }
    });
    load();
  }

  QZ.dupes = { open, find };
})();
