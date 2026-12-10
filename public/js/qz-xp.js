// The XP jar on a teacher's profile. Self-contained (no other qz files needed).
(function () {
  'use strict';
  const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => Math.round(Number(v) || 0).toLocaleString('en-US');
  const day = v => new Date(`${v}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  function html(data, own) {
    const level = data.level;
    const rules = data.rules || [];
    const label = Object.fromEntries(rules.map(r => [r.key, r.label]));
    return `
      <div class="rounded-3xl p-4 md:p-5 text-white shadow-lg" style="background:linear-gradient(135deg,#24124A,#6A3FD8)">
        <div class="flex items-center gap-3">
          <div class="w-14 h-14 rounded-2xl grid place-items-center text-2xl font-black shrink-0" style="background:#FACC15;color:#422006" aria-hidden="true">${level.number}</div>
          <div class="flex-1 min-w-0">
            <div class="flex flex-wrap items-baseline justify-between gap-x-3">
              <b class="text-lg font-black">${esc(level.name)}</b>
              <b class="text-2xl font-black" style="font-variant-numeric:tabular-nums" data-xp-total>${num(data.total)} XP</b>
            </div>
            <div class="h-2.5 rounded-full overflow-hidden my-1" style="background:rgba(255,255,255,.22)" role="progressbar" aria-valuenow="${level.progress}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress to the next level">
              <div class="h-full rounded-full" style="width:${level.progress}%;background:linear-gradient(90deg,#FACC15,#4ade80)"></div>
            </div>
            <p class="text-[11px] font-bold" style="opacity:.9">${level.next === null ? 'Top level reached' : `${num(level.next - data.total)} XP to ${esc(level.next_name)}`} · ${num(data.month)} this month · ${num(data.today)} today</p>
          </div>
        </div>
        <button type="button" data-xp-more aria-expanded="false" class="mt-3 w-full py-2 rounded-xl text-[11px] font-black uppercase tracking-widest" style="background:rgba(255,255,255,.16)">${own ? 'How I earn XP' : 'How this XP was earned'}</button>
      </div>
      <div data-xp-detail class="hidden mt-2 rounded-3xl border border-slate-200 bg-white p-4">
        <ul class="divide-y divide-slate-100">${rules.map(r => `
          <li class="flex items-center gap-3 py-2">
            <div class="flex-1 min-w-0">
              <p class="text-sm font-bold text-slate-800">${esc(r.label)}</p>
              <p class="text-[11px] font-bold text-slate-400">+${num(r.xp)} XP${r.daily_cap === null ? '' : ` · up to ${num(r.daily_cap)} a day`}</p>
            </div>
            <b class="text-sm font-black shrink-0 ${data.by_kind[r.key] ? 'text-indigo-700' : 'text-slate-300'}" style="font-variant-numeric:tabular-nums">${num(data.by_kind[r.key])}</b>
          </li>`).join('')}</ul>
        <p class="text-[10px] font-black uppercase tracking-widest text-slate-400 mt-3 mb-1">Recently earned</p>
        ${(data.recent || []).length ? `<ul class="space-y-1">${data.recent.map(r => `
          <li class="flex gap-3 text-xs font-bold text-slate-600"><span class="w-14 shrink-0 text-slate-400">${day(r.day)}</span><span class="flex-1 min-w-0">${esc(label[r.kind] || r.kind)}${r.times > 1 && r.kind !== 't_active' ? ` ×${r.times}` : ''}</span><b class="text-emerald-600 shrink-0">+${num(r.xp)}</b></li>`).join('')}</ul>`
          : '<p class="text-xs font-bold text-slate-400">Nothing yet. Your XP appears here as you work in the portal.</p>'}
      </div>`;
  }

  async function mount(el, teacherId) {
    const me = (window.APP_USER && window.APP_USER.user_id) || '';
    try {
      const res = await fetch('/api/xp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_xp', payload: { teacher_id: teacherId }, user_id: me }),
      });
      const data = await res.json();
      if (!el.isConnected) return;
      if (data.result !== 'success') { el.remove(); return; }
      el.innerHTML = html(data, String(teacherId) === String(me));
      el.querySelector('[data-xp-more]').addEventListener('click', e => {
        const detail = el.querySelector('[data-xp-detail]');
        detail.classList.toggle('hidden');
        e.currentTarget.setAttribute('aria-expanded', String(!detail.classList.contains('hidden')));
      });
    } catch (err) {
      console.error(err);
      el.remove(); // the profile itself must never depend on this card
    }
  }

  window.CCPCTeacherXp = { mount };
})();
