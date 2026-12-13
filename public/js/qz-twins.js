// Question Bank: link each Bangla Version question to its English Version twin.
// A quiz that takes a question with its twin shows every student the wording of their
// own language. Needs qz-common.js. Plain script.
(function () {
  'use strict';
  const QZ = window.QZ;
  const esc = QZ.esc;
  const LETTERS = 'ABCDEF';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  const letters = q => (q.correct || []).map(i => LETTERS[i]).join(', ');
  const one = (q, tag, tone) => `
    <div class="min-w-0 rounded-xl ${tone} p-2.5">
      <p class="text-[10px] font-black uppercase tracking-widest opacity-70">${tag} · ${esc(q.topic || '')}</p>
      <p class="qz-font text-sm font-bold text-slate-800 break-words mt-0.5">${esc(q.text) || (q.picture ? '🖼 Picture question' : '(no text)')}</p>
      <ol class="mt-1 space-y-0.5 text-xs font-semibold text-slate-600">${(q.options || []).map((t, i) => `<li class="${(q.correct || []).includes(i) ? 'text-emerald-700 font-black' : ''}">${LETTERS[i]}. ${esc(t)}</li>`).join('')}</ol>
    </div>`;
  const pairCard = (p, checkbox, extra) => `
    <li class="rounded-2xl border border-slate-200 p-2.5" data-pair="${p.en.id}:${p.bn.id}">
      <div class="flex items-start gap-2">
        ${checkbox ? `<input type="checkbox" class="qz-check w-5 h-5 mt-1 accent-indigo-600 shrink-0" data-tick aria-label="Link this pair" checked>` : ''}
        <div class="grid md:grid-cols-2 gap-2 grow min-w-0">${one(p.en, 'English', 'bg-sky-50')}${one(p.bn, 'Bangla', 'bg-amber-50')}</div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 mt-1.5 pl-7">
        <span class="text-[11px] font-black text-emerald-700">Correct answer ${esc(letters(p.en))} in both</span>${extra || ''}
      </div>
    </li>`;

  function open({ canSeeAll, onChange }) {
    const S = { scope: 'mine', tab: 'check', data: null, find: '', pickEn: null, pickBn: null, token: 0 };
    const modal = QZ.modal({
      id: 'qzTwinsModal', title: 'Bangla and English twins', size: 'xl',
      html: `
        <p class="text-xs font-bold text-slate-500 mb-2">A question and its translation can be linked. When a quiz takes one of them, it takes both, and each student reads the language of their own section. Check each pair, then link it. Only questions with the same number of options and the same correct answer position can be linked.</p>
        ${canSeeAll ? `<select class="qz-input !w-auto mb-2" data-scope aria-label="Look in"><option value="mine">My questions</option><option value="all">All teachers</option></select>` : ''}
        <div class="flex gap-1 overflow-x-auto mb-2" data-tabs></div>
        <div data-view><p class="py-8 text-center text-indigo-500"><span class="qz-spin"></span></p></div>`,
      footer: '<span class="mr-auto text-xs font-black text-slate-500 qz-num" data-n></span><button type="button" class="qz-btn qz-btn-plain" data-x>Close</button><button type="button" class="qz-btn qz-btn-go hidden" data-go></button>',
    });
    const $ = sel => modal.el.querySelector(sel);

    const tabs = () => {
      const d = S.data;
      const list = [['check', `To check${d ? ` (${d.suggestion_count})` : ''}`], ['hand', 'Link by hand'], ['linked', `Linked${d ? ` (${d.linked_count})` : ''}`]];
      $('[data-tabs]').innerHTML = list.map(([v, label]) => `<button type="button" data-tab="${v}" class="qz-tab ${S.tab === v ? 'on' : 'bg-slate-100'}">${label}</button>`).join('');
    };

    const go = () => {
      const button = $('[data-go]');
      if (S.tab === 'check') {
        const n = modal.el.querySelectorAll('[data-tick]:checked').length;
        button.classList.toggle('hidden', !n);
        button.textContent = `Link ${plural(n, 'pair')}`;
      } else if (S.tab === 'hand') {
        button.classList.toggle('hidden', !(S.pickEn && S.pickBn));
        button.textContent = 'Link these two';
      } else button.classList.add('hidden');
    };

    const view = () => {
      const d = S.data;
      tabs();
      const body = $('[data-view]');
      if (!d) { body.innerHTML = '<p class="py-8 text-center text-indigo-500"><span class="qz-spin"></span></p>'; go(); return; }
      if (S.tab === 'check') {
        $('[data-n]').textContent = '';
        body.innerHTML = d.suggestions.length
          ? `<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-2"><p class="text-xs font-black text-slate-500">${plural(d.suggestion_count, 'likely pair')}${d.suggestion_count > d.suggestions.length ? `, showing ${d.suggestions.length}` : ''}. Untick any that are not the same question.</p>
              <span class="flex gap-4 text-xs font-black text-indigo-600"><button type="button" data-all>Tick all</button><button type="button" data-none>Untick all</button></span></div>
             <ul class="space-y-2">${d.suggestions.map(p => pairCard(p, true)).join('')}</ul>`
          : '<p class="py-8 text-center text-xs font-bold text-slate-400">No likely pairs left. Use “Link by hand” for the rest.</p>';
      } else if (S.tab === 'linked') {
        $('[data-n]').textContent = '';
        body.innerHTML = d.linked.length
          ? `<ul class="space-y-2">${d.linked.map(p => pairCard(p, false, `<button type="button" data-unlink="${p.en.id}" class="qz-btn qz-btn-plain">Unlink</button>`)).join('')}</ul>${d.linked_count > d.linked.length ? `<p class="text-[11px] font-bold text-slate-400 mt-2">Showing ${d.linked.length} of ${d.linked_count}.</p>` : ''}`
          : '<p class="py-8 text-center text-xs font-bold text-slate-400">Nothing is linked yet.</p>';
      } else {
        const term = QZ.norm(S.find);
        const keep = q => !term || QZ.norm(`${q.text} ${q.chapter} ${q.topic}`).includes(term);
        const list = (qs, key, tag, tone) => {
          const shown = qs.filter(keep).slice(0, 80);
          return `<div class="min-w-0"><p class="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">${tag} · ${plural(qs.length, 'question')} not linked</p>
            <ul class="space-y-1.5 overflow-y-auto pr-1" style="max-height:46vh">${shown.map(q => `
              <li><label class="flex gap-2 rounded-xl border ${S[key] === q.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'} p-2 cursor-pointer">
                <input type="radio" name="twin-${key}" class="mt-1 accent-indigo-600 shrink-0" data-pick="${key}" value="${q.id}" ${S[key] === q.id ? 'checked' : ''}>
                <span class="min-w-0"><span class="block text-[10px] font-black text-slate-400">${esc(q.class_name)} · ${esc(q.subject)} · ${esc(q.topic)} · answer ${esc(letters(q))} of ${q.options.length}</span>
                <span class="qz-font block text-sm font-bold text-slate-800 break-words">${esc(q.text) || '🖼 Picture question'}</span></span></label></li>`).join('') || '<li class="text-xs font-bold text-slate-400 py-4 text-center">None.</li>'}</ul></div>`;
        };
        body.innerHTML = `<input type="search" class="qz-input mb-2" data-find placeholder="Search the words or topic" aria-label="Search" value="${esc(S.find)}">
          <div class="grid md:grid-cols-2 gap-3">${list(d.unlinked.en, 'pickEn', 'English')}${list(d.unlinked.bn, 'pickBn', 'Bangla')}</div>`;
        $('[data-n]').textContent = S.pickEn && S.pickBn ? '1 English + 1 Bangla picked' : '';
      }
      go();
    };

    const load = async () => {
      const token = ++S.token;
      S.data = null; view();
      try {
        const res = await QZ.api('twin_overview', { scope: S.scope });
        if (token !== S.token || !modal.el.isConnected) return;
        S.data = res; S.pickEn = S.pickBn = null; view();
      } catch (err) { QZ.fail(err); }
    };

    const link = async pairs => {
      const res = await QZ.api('link_twins', { pairs });
      QZ.toast(`${plural(res.linked, 'pair')} linked.${res.skipped.length ? ` ${res.skipped.length} could not be: ${res.skipped[0].why}` : ''}`, res.skipped.length ? 'info' : 'success');
      if (onChange) onChange();
      await load();
    };

    modal.el.addEventListener('click', async e => {
      const t = e.target;
      const tab = t.closest('[data-tab]');
      if (tab) { S.tab = tab.dataset.tab; view(); return; }
      if (t.closest('[data-all]') || t.closest('[data-none]')) { const on = !!t.closest('[data-all]'); modal.el.querySelectorAll('[data-tick]').forEach(c => { c.checked = on; }); go(); return; }
      const un = t.closest('[data-unlink]');
      if (un) {
        if (!(await QZ.confirm('Unlink this pair? Quizzes that already hold both wordings keep them.'))) return;
        try { await QZ.api('unlink_twins', { ids: [Number(un.dataset.unlink)] }); QZ.toast('Unlinked.'); if (onChange) onChange(); await load(); } catch (err) { QZ.fail(err); }
      }
    });
    modal.el.addEventListener('change', e => {
      const t = e.target;
      if (t.hasAttribute('data-tick')) go();
      else if (t.dataset.pick) { S[t.dataset.pick] = Number(t.value); view(); }
      else if (t.hasAttribute('data-scope')) { S.scope = t.value; load(); }
    });
    modal.el.addEventListener('input', e => {
      if (!e.target.hasAttribute('data-find')) return;
      S.find = e.target.value;
      const at = e.target.selectionStart;
      view();
      const box = $('[data-find]'); if (box) { box.focus(); box.setSelectionRange(at, at); }
    });
    $('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      try {
        if (S.tab === 'check') {
          const pairs = [...modal.el.querySelectorAll('[data-tick]:checked')].map(c => { const [en, bn] = c.closest('[data-pair]').dataset.pair.split(':').map(Number); return { en_id: en, bn_id: bn }; });
          if (pairs.length) await link(pairs);
        } else if (S.pickEn && S.pickBn) await link([{ en_id: S.pickEn, bn_id: S.pickBn }]);
      } catch (err) { QZ.fail(err); }
    }));
    load();
  }

  QZ.twins = { open };
})();
