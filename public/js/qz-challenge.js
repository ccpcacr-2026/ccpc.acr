// Challenge (Arena), teacher side: set a round up for a class and section, watch the duels,
// close the round and crown the winner. Students play in ccpc-students (Study Zone > Arena).
// Loaded with the other quiz tools; uses the QZ helpers from qz-common.js.
// API: app/api/challenge-admin/route.js (rules: lib/challenge-core.mjs).
(function () {
  'use strict';

  const QZ = (window.QZ = window.QZ || {});
  const esc = QZ.esc;

  const STATE = {
    draft: ['Draft', 'bg-slate-100 text-slate-600'], scheduled: ['Starts soon', 'bg-sky-50 text-sky-700'], open: ['Open', 'bg-emerald-50 text-emerald-700'],
    paused: ['Paused', 'bg-amber-50 text-amber-800'], ended: ['Ended', 'bg-slate-100 text-slate-600'], closed: ['Closed', 'bg-indigo-50 text-indigo-700'],
  };
  const DUEL = {
    pending: ['Waiting for reply', 'bg-amber-50 text-amber-800'], accepted: ['Playing', 'bg-sky-50 text-sky-700'], done: ['Finished', 'bg-emerald-50 text-emerald-700'],
    declined: ['Declined', 'bg-slate-100 text-slate-500'], expired: ['Ran out of time', 'bg-slate-100 text-slate-500'], cancelled: ['Cancelled', 'bg-rose-50 text-rose-700'],
  };
  const THEMES = [['ocean', 'Ocean'], ['sunset', 'Sunset'], ['forest', 'Forest'], ['galaxy', 'Galaxy'], ['candy', 'Candy'], ['ember', 'Ember']];

  let host = null;
  let rounds = [];
  let canSeeAll = false;
  let all = false;
  let current = null;       // the open round's detail
  let tab = 'standings';
  let rates = null;

  async function api(action, payload) {
    let res;
    try {
      res = await fetch('/api/challenge-admin', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload: payload || {}, user_id: QZ.userId() }),
      });
    } catch (_) { throw new Error('No connection. Check your internet and try again.'); }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.result !== 'success') {
      const err = new Error((body && body.message) || `Server error (${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  const chip = (map, key) => `<span class="qz-chip ${map[key][1]}">${map[key][0]}</span>`;
  const when = v => (v ? QZ.fmtDateTime(v) : '—');
  const toLocal = v => { if (!v) return ''; const d = new Date(v); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
  const fromLocal = v => (v ? new Date(v).toISOString() : null);
  const audienceText = a => ((a && a.sections) || []).map(s => `${s.class}${s.section ? ' ' + s.section : ''}`).join(', ') || '—';
  const secs = n => QZ.fmtDuration ? QZ.fmtDuration(n) : `${n}s`;

  // ── Rounds list ───────────────────────────────────────────────────────────

  async function mount(el) {
    QZ.injectStyle();
    host = el;
    host.classList.add('qz-page');
    if (QZ.readOnly()) all = true;   // the Principal looks at every teacher's rounds
    host.innerHTML = '<div class="py-16 text-center text-indigo-500"><span class="qz-spin"></span></div>';
    try { if (!rates) rates = await api('get_xp_rates').catch(() => null); await loadList(); } catch (err) { host.innerHTML = `<p class="py-16 text-center text-sm font-bold text-red-600">${esc(err.message)}</p>`; }
  }

  async function loadList() {
    const res = await api('list_rounds', { all });
    rounds = res.rounds; canSeeAll = res.can_see_all;
    drawList();
  }

  function roundCard(r) {
    const d = r.duels || {};
    const total = Object.values(d).reduce((a, b) => a + b, 0);
    return `<button type="button" data-open="${r.id}" class="qz-solid text-left rounded-3xl border border-slate-200 p-4 hover:border-indigo-400 hover:shadow-md transition w-full">
      <div class="flex items-start justify-between gap-2"><b class="qz-font text-base text-slate-800 break-words">${esc(r.title)}</b>${chip(STATE, r.state)}</div>
      <p class="text-xs font-bold text-slate-500 mt-1">${esc(audienceText(r.audience))}${r.subject ? ' · ' + esc(r.subject) : ''}</p>
      <div class="flex flex-wrap gap-1.5 mt-3 text-[11px] font-black">
        <span class="qz-chip bg-slate-100 text-slate-600">${r.per_duel} questions · ${r.question_sec}s</span>
        <span class="qz-chip bg-slate-100 text-slate-600">${r.pick_mode === 'student' ? 'Student picks topic' : 'System picks'}</span>
        <span class="qz-chip bg-emerald-50 text-emerald-700">${d.done || 0} finished</span>
        ${d.pending || d.accepted ? `<span class="qz-chip bg-amber-50 text-amber-800">${(d.pending || 0) + (d.accepted || 0)} running</span>` : ''}
        ${total ? '' : '<span class="qz-chip bg-slate-100 text-slate-500">No duels yet</span>'}
      </div>
      <p class="text-[11px] font-bold text-slate-400 mt-2">Closes ${when(r.closes_at)}${r.created_by_name && canSeeAll ? ' · ' + esc(r.created_by_name) : ''}</p>
      ${(r.champions || []).length ? `<p class="text-xs font-black text-indigo-700 mt-2">👑 ${esc(r.champions.map(c => c.name).join(', '))}</p>` : ''}
    </button>`;
  }

  function drawList() {
    current = null;
    host.innerHTML = `
      <div class="max-w-5xl mx-auto qz-font">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div><h2 class="font-black text-slate-800 text-lg">Challenge rounds</h2>
            <p class="text-xs font-bold text-slate-500">Students challenge a classmate to a quiz duel. You choose the questions, the class and the deadline.${rates ? ` Students earn ${rates.play} XP for playing and ${rates.win} more for winning; you earn ${rates.teacher} XP for every finished pair.` : ''}</p></div>
          <div class="flex gap-2">${canSeeAll ? `<label class="qz-btn qz-btn-plain gap-2"><input type="checkbox" data-all ${all ? 'checked' : ''}> All teachers</label>` : ''}${QZ.readOnly() ? '' : '<button type="button" data-new class="qz-btn qz-btn-primary">+ New round</button>'}</div>
        </div>
        ${rounds.length ? `<div class="grid gap-3 md:grid-cols-2 lg:grid-cols-3">${rounds.map(roundCard).join('')}</div>` : '<div class="qz-solid rounded-3xl border border-dashed border-slate-300 p-10 text-center"><p class="text-3xl mb-2">⚔️</p><p class="font-black text-slate-700">No challenge round yet</p><p class="text-xs font-bold text-slate-500 mt-1">Make one: pick a class, add questions from your bank, set the deadline.</p></div>'}
      </div>`;
    host.onclick = e => {
      if (e.target.closest('[data-new]')) return openEditor(null);
      const open = e.target.closest('[data-open]');
      if (open) return openRound(Number(open.dataset.open));
    };
    host.onchange = e => { if (e.target.hasAttribute('data-all')) { all = e.target.checked; loadList().catch(QZ.fail); } };
    QZ.icons();
  }

  // ── One round ─────────────────────────────────────────────────────────────

  async function openRound(id, keepTab) {
    host.innerHTML = '<div class="py-16 text-center text-indigo-500"><span class="qz-spin"></span></div>';
    try {
      current = await api('get_round', { id });
      if (!keepTab) tab = 'standings';
      drawRound();
    } catch (err) { QZ.fail(err); loadList().catch(() => {}); }
  }

  const standingRows = list => list.map(r => `<tr class="border-t border-slate-100"><td class="py-2 pr-3 font-black qz-num">${r.place === 1 ? '👑 ' : ''}${r.place}</td><td class="py-2 pr-3 font-bold">${esc(r.name)}</td><td class="py-2 pr-3 qz-num text-right font-black text-indigo-700">${r.xp}</td><td class="py-2 pr-3 qz-num text-right">${r.wins}</td><td class="py-2 pr-3 qz-num text-right">${r.losses}</td><td class="py-2 pr-3 qz-num text-right">${r.draws}</td><td class="py-2 qz-num text-right">${secs(Math.round(r.time))}</td></tr>`).join('');
  const standingCards = list => list.map(r => `<div class="qz-solid rounded-2xl border border-slate-200 p-3 flex items-center gap-3"><span class="w-9 text-center font-black text-lg qz-num">${r.place === 1 ? '👑' : r.place}</span><div class="min-w-0 grow"><b class="block break-words">${esc(r.name)}</b><span class="text-[11px] font-bold text-slate-500">${r.wins} win${r.wins === 1 ? '' : 's'} · ${r.losses} lost · ${r.draws} draw${r.draws === 1 ? '' : 's'}</span></div><b class="text-indigo-700 qz-num">${r.xp} XP</b></div>`).join('');

  const scoreOf = (d, id) => (d.result && d.result[id] ? `${d.result[id].points} pts · ${d.result[id].correct}/${d.questions} right · ${d.result[id].xp} XP` : '');
  const winnerOf = d => (d.status === 'done' ? (d.winner_id ? `🏆 ${esc(d.winner_id === d.challenger_id ? d.challenger_name : d.opponent_name)}` : '🤝 Draw') : '');

  function duelRows(list) {
    return list.map(d => `<tr class="border-t border-slate-100 align-top">
      <td class="py-2 pr-3 font-bold">${esc(d.challenger_name)} <span class="text-slate-400">vs</span> ${esc(d.opponent_name)}<br><span class="text-[11px] text-slate-400">${esc(d.class)} ${esc(d.section)}${d.topic ? ' · ' + esc(d.topic) : ''}</span></td>
      <td class="py-2 pr-3">${chip(DUEL, d.status)}${d.reason ? `<br><span class="text-[11px] text-slate-500">${esc(d.reason)}</span>` : ''}</td>
      <td class="py-2 pr-3 text-xs">${d.result ? `${esc(d.challenger_name)}: ${scoreOf(d, d.challenger_id)}<br>${esc(d.opponent_name)}: ${scoreOf(d, d.opponent_id)}` : '<span class="text-slate-400">Sealed until both finish</span>'}</td>
      <td class="py-2 pr-3 font-black">${winnerOf(d)}</td>
      <td class="py-2 pr-3 text-xs text-slate-500">${when(d.expires_at)}</td>
      <td class="py-2 text-right">${['pending', 'accepted', 'declined', 'expired'].includes(d.status) ? `<button type="button" data-cancel="${d.id}" class="qz-btn qz-btn-danger" style="min-height:32px;padding:4px 10px">Cancel</button>` : ''}</td></tr>`).join('');
  }
  function duelCards(list) {
    return list.map(d => `<div class="qz-solid rounded-2xl border border-slate-200 p-3">
      <div class="flex items-start justify-between gap-2"><b class="break-words">${esc(d.challenger_name)} <span class="text-slate-400">vs</span> ${esc(d.opponent_name)}</b>${chip(DUEL, d.status)}</div>
      <p class="text-[11px] font-bold text-slate-400">${esc(d.class)} ${esc(d.section)}${d.topic ? ' · ' + esc(d.topic) : ''} · until ${when(d.expires_at)}</p>
      ${d.result ? `<p class="text-xs mt-2">${esc(d.challenger_name)}: ${scoreOf(d, d.challenger_id)}<br>${esc(d.opponent_name)}: ${scoreOf(d, d.opponent_id)}</p><p class="font-black text-sm mt-1">${winnerOf(d)}</p>` : '<p class="text-xs text-slate-400 mt-2">Scores stay sealed until both have played.</p>'}
      ${d.reason ? `<p class="text-[11px] text-slate-500 mt-1">${esc(d.reason)}</p>` : ''}
      ${['pending', 'accepted', 'declined', 'expired'].includes(d.status) ? `<button type="button" data-cancel="${d.id}" class="qz-btn qz-btn-danger mt-2" style="min-height:32px;padding:4px 10px">Cancel this duel</button>` : ''}</div>`).join('');
  }

  function drawRound() {
    const { round: r, standings, duels, flags, counts, champions } = current;
    const mobile = QZ.isMobile();
    const mine = !QZ.readOnly() && (canSeeAll || r.created_by === QZ.userId());
    const closed = r.status === 'closed';
    const body = {
      standings: standings.length
        ? (mobile ? `<div class="grid gap-2">${standingCards(standings)}</div>` : `<div class="qz-solid rounded-3xl border border-slate-200 p-4 overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-[10px] font-black uppercase tracking-wider text-slate-400 text-left"><th class="pb-2">#</th><th class="pb-2">Student</th><th class="pb-2 text-right">XP</th><th class="pb-2 text-right">Won</th><th class="pb-2 text-right">Lost</th><th class="pb-2 text-right">Draw</th><th class="pb-2 text-right">Time</th></tr></thead><tbody>${standingRows(standings)}</tbody></table></div>`)
        : '<p class="text-center text-xs font-bold text-slate-400 py-10">No finished duel yet.</p>',
      duels: duels.length
        ? (mobile ? `<div class="grid gap-2">${duelCards(duels)}</div>` : `<div class="qz-solid rounded-3xl border border-slate-200 p-4 overflow-x-auto"><table class="w-full text-sm"><thead><tr class="text-[10px] font-black uppercase tracking-wider text-slate-400 text-left"><th class="pb-2">Pair</th><th class="pb-2">Status</th><th class="pb-2">Result</th><th class="pb-2">Winner</th><th class="pb-2">Until</th><th></th></tr></thead><tbody>${duelRows(duels)}</tbody></table></div>`)
        : '<p class="text-center text-xs font-bold text-slate-400 py-10">Nobody has challenged anyone yet.</p>',
      flags: flags.length
        ? `<div class="grid gap-2">${flags.map(f => `<div class="qz-solid rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm"><b>${esc(f.name)}</b> <span class="text-slate-600">· ${esc(f.why)}</span><button type="button" data-flagduel="${f.duel_id}" class="ml-2 text-xs font-black text-indigo-700 underline">See duel</button></div>`).join('')}</div><p class="text-[11px] font-bold text-slate-400 mt-3">A side that barely played, or scored zero, may be two friends swapping wins. XP already paid cannot be taken back, so look at these before you close the round.</p>`
        : '<p class="text-center text-xs font-bold text-slate-400 py-10">Nothing looks odd.</p>',
    }[tab];
    host.innerHTML = `
      <div class="max-w-5xl mx-auto qz-font">
        <button type="button" data-back class="text-xs font-black text-indigo-700 mb-2">‹ All rounds</button>
        <div class="qz-hero p-5 mb-4" style="--t1:#312e81;--t2:#7c3aed">
          ${window.SZFont ? SZFont.button('absolute right-3 top-3 z-10') : ''}
          <div class="flex flex-wrap items-start justify-between gap-2"><div><h2 class="font-black text-xl break-words">⚔️ ${esc(r.title)}</h2><p class="text-xs font-bold opacity-90 mt-1">${esc(audienceText(r.audience))} · ${r.per_duel} questions · ${r.question_sec}s each · ${r.pick_mode === 'student' ? 'student picks the topic' : 'system picks the questions'}</p></div>${chip(STATE, r.state)}</div>
          <p class="text-xs font-bold opacity-90 mt-2">Opens ${when(r.opens_at)} · closes ${when(r.closes_at)} · ${r.pair_hours} h per pair · up to ${r.max_sent} challenges each · pool of ${r.pool}${r.live ? ' · live play on' : ''}</p>
          ${champions && champions.length ? `<p class="font-black mt-3">👑 ${closed ? 'Ultimate winner' : 'Leading now'}: ${esc(champions.map(c => `${c.name} (${c.xp} XP)`).join(', '))}</p>` : ''}
        </div>
        ${mine ? `<div class="flex flex-wrap gap-2 mb-4">
          ${closed ? '' : `<button type="button" data-edit class="qz-btn qz-btn-plain">Edit</button>
          ${r.status === 'paused' ? '<button type="button" data-status="open" class="qz-btn qz-btn-go">Resume</button>' : '<button type="button" data-status="paused" class="qz-btn qz-btn-plain">Pause</button>'}
          <button type="button" data-extend class="qz-btn qz-btn-plain">Change closing date</button>
          <button type="button" data-status="closed" class="qz-btn qz-btn-fun">Close & crown the winner</button>`}
          <button type="button" data-export class="qz-btn qz-btn-plain">Export</button>
          <button type="button" data-delete class="qz-btn qz-btn-danger">Delete</button></div>` : ''}
        <div class="qz-stats mb-4">${[['Finished', counts.done || 0], ['Running', (counts.pending || 0) + (counts.accepted || 0)], ['Ran out', counts.expired || 0], ['Declined', counts.declined || 0], ['Cancelled', counts.cancelled || 0], ['Pool', r.pool]].map(([k, v]) => `<div class="qz-solid rounded-2xl border border-slate-200 p-3 text-center"><b class="block text-lg qz-num">${v}</b><span class="text-[10px] font-black uppercase text-slate-500">${k}</span></div>`).join('')}</div>
        <div class="qz-tabs mb-3">${[['standings', 'Standings'], ['duels', `Duels (${duels.length})`], ['flags', `To check (${flags.length})`]].map(([k, l]) => `<button type="button" data-tab="${k}" class="qz-tab ${tab === k ? 'on' : 'bg-slate-100'}">${l}</button>`).join('')}</div>
        ${body}
      </div>`;
    host.onchange = null;
    host.onclick = onRoundClick;
    QZ.icons();
  }

  async function onRoundClick(e) {
    const r = current.round;
    if (e.target.closest('[data-back]')) return loadList().catch(QZ.fail);
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; return drawRound(); }
    const flag = e.target.closest('[data-flagduel]');
    if (flag) { tab = 'duels'; return drawRound(); }
    if (e.target.closest('[data-edit]')) return openEditor(r.id);
    const st = e.target.closest('[data-status]');
    if (st) {
      const status = st.dataset.status;
      if (status === 'closed' && !(await QZ.confirm('Close this round now? Running duels end, nobody can send new challenges and the ultimate winner is announced.'))) return;
      return QZ.busy(st, async () => { try { await api('set_round_status', { id: r.id, status }); QZ.toast(status === 'closed' ? 'Round closed. The winner is crowned.' : 'Saved.'); if (status === 'closed') QZ.confetti && QZ.confetti(); await openRound(r.id, true); } catch (err) { QZ.fail(err); } });
    }
    if (e.target.closest('[data-extend]')) return openExtend();
    const cancel = e.target.closest('[data-cancel]');
    if (cancel) {
      if (!(await QZ.confirm('Cancel this duel? The students cannot play it any more.'))) return;
      return QZ.busy(cancel, async () => { try { await api('cancel_duel', { id: Number(cancel.dataset.cancel) }); QZ.toast('Duel cancelled.'); await openRound(r.id, true); } catch (err) { QZ.fail(err); } });
    }
    const del = e.target.closest('[data-delete]');
    if (del) {
      if (!(await QZ.confirm('Delete this round and all its duels? This cannot be undone.'))) return;
      return QZ.busy(del, async () => { try { await api('delete_round', { id: r.id }); QZ.toast('Round deleted.'); await loadList(); } catch (err) { QZ.fail(err); } });
    }
    if (e.target.closest('[data-export]')) return exportRound();
  }

  function openExtend() {
    const r = current.round;
    const modal = QZ.modal({
      id: 'chExtendModal', title: 'Change the closing date', size: 'sm',
      html: `<label class="qz-label">Round closes</label><input type="datetime-local" class="qz-input" data-closes value="${toLocal(r.closes_at)}"><p class="text-[11px] font-bold text-slate-500 mt-2">Duels that were limited by the old date move to the new one.</p>`,
      footer: '<button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Save</button>',
    });
    modal.foot.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      try { await api('extend_round', { id: r.id, closes_at: fromLocal(modal.body.querySelector('[data-closes]').value) }); modal.close(); QZ.toast('Closing date changed.'); await openRound(r.id, true); } catch (err) { QZ.fail(err); }
    }));
  }

  // Excel (or CSV when the spreadsheet tool is not there): standings and duels.
  async function exportRound() {
    const { round: r, standings, duels } = current;
    const rows1 = [['Place', 'Student', 'XP', 'Won', 'Lost', 'Draw', 'Duels', 'Time (s)'], ...standings.map(s => [s.place, s.name, s.xp, s.wins, s.losses, s.draws, s.duels, Math.round(s.time)])];
    const rows2 = [['Challenger', 'Opponent', 'Class', 'Section', 'Topic', 'Status', 'Winner', 'Challenger points', 'Opponent points', 'Reason'],
      ...duels.map(d => [d.challenger_name, d.opponent_name, d.class, d.section, d.topic, (DUEL[d.status] || [d.status])[0], d.status === 'done' ? (d.winner_id ? (d.winner_id === d.challenger_id ? d.challenger_name : d.opponent_name) : 'Draw') : '',
        d.result && d.result[d.challenger_id] ? d.result[d.challenger_id].points : '', d.result && d.result[d.opponent_id] ? d.result[d.opponent_id].points : '', d.reason || ''])];
    try {
      if (typeof ensureXLSX === 'function') await ensureXLSX();
      if (window.XLSX) {
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(rows1), 'Standings');
        window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(rows2), 'Duels');
        window.XLSX.writeFile(wb, QZ.safeName(`Challenge ${r.title}`) + '.xlsx');
        return;
      }
    } catch (_) { /* fall back to CSV */ }
    const csv = rows => rows.map(row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    QZ.download(new Blob(['﻿' + csv(rows1) + '\n\n' + csv(rows2)], { type: 'text/csv;charset=utf-8' }), QZ.safeName(`Challenge ${r.title}`) + '.csv');
  }

  // ── Editor ────────────────────────────────────────────────────────────────

  async function openEditor(id) {
    let detail = null;
    try { detail = id ? current && current.round.id === id ? current : await api('get_round', { id }) : null; } catch (err) { return QZ.fail(err); }
    let audienceOptions;
    try { audienceOptions = await QZ.api('get_audience_options'); } catch (err) { return QZ.fail(err); }
    const r = detail ? detail.round : {};
    const E = {
      id: r.id || null, title: r.title || '', sections: ((r.audience && r.audience.sections) || []).map(s => ({ ...s })), pick_mode: r.pick_mode || 'system',
      per_duel: r.per_duel || 10, question_sec: r.question_sec || 20, pair_hours: r.pair_hours || 24, max_sent: r.max_sent || 3, live: r.live !== false, theme: r.theme || 'ocean',
      opens_at: toLocal(r.opens_at), closes_at: toLocal(r.closes_at || new Date(Date.now() + 7 * 86400000)),
      pool: new Map(((detail && detail.pool) || []).map(q => [q.bank_id, { bank_id: q.bank_id, text: q.text, topic: q.topic, chapter: q.chapter }])),
      classPick: '', publish: true,
    };
    const modal = QZ.modal({
      id: 'chEditModal', title: id ? 'Edit round' : 'New challenge round', size: 'lg',
      html: '<div data-form></div>',
      footer: `<span class="mr-auto text-[11px] font-bold text-slate-500" data-hint></span>${id ? '' : '<button type="button" class="qz-btn qz-btn-plain" data-draft>Save as draft</button>'}<button type="button" class="qz-btn qz-btn-primary" data-go>${id ? 'Save' : 'Start the round'}</button>`,
    });
    const form = modal.body.querySelector('[data-form]');
    const topicsOf = () => { const m = new Map(); [...E.pool.values()].forEach(q => { const n = (q.topic || q.chapter || '').trim(); if (n) m.set(n, (m.get(n) || 0) + 1); }); return m; };
    const draw = () => {
      const cls = audienceOptions.classes.find(c => c.name === E.classPick) || null;
      const topics = topicsOf();
      form.innerHTML = `
        <div class="grid gap-4">
          <div><label class="qz-label">Round title</label><input class="qz-input" data-f="title" value="${esc(E.title)}" placeholder="e.g. Force and Motion duel"></div>
          <div><label class="qz-label">Who may play (class and section)</label>
            <div class="flex flex-wrap gap-1.5 mb-2">${E.sections.map((s, i) => `<span class="qz-chip bg-indigo-50 text-indigo-700">${esc(s.class)} ${esc(s.section)}${s.session ? ' · ' + esc(s.session) : ''} <button type="button" data-rmsec="${i}" aria-label="Remove">✕</button></span>`).join('') || '<span class="text-xs font-bold text-slate-400">Nothing chosen yet.</span>'}</div>
            <div class="flex flex-wrap gap-2"><select class="qz-input" style="max-width:200px" data-f="classPick"><option value="">Class…</option>${audienceOptions.classes.map(c => `<option ${c.name === E.classPick ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
              ${cls ? `<div class="flex flex-wrap gap-1.5 items-center">${cls.sections.map(s => `<button type="button" data-addsec="${esc(s.name)}" class="qz-btn qz-btn-plain" style="min-height:34px">+ ${esc(s.name) || '(no section)'} <small class="text-slate-400">${s.count}</small></button>`).join('')}</div>` : ''}</div>
            <p class="text-[11px] font-bold text-slate-500 mt-1">Students can only challenge classmates from their own class and section.</p></div>
          <div><label class="qz-label">Question pool (${E.pool.size})</label>
            <div class="flex flex-wrap gap-2 items-center mb-2"><button type="button" data-pick class="qz-btn qz-btn-plain">+ Add questions from the bank</button>${E.pool.size ? '<button type="button" data-clear class="qz-btn qz-btn-danger" style="min-height:34px">Clear</button>' : ''}</div>
            ${E.pool.size ? `<div class="flex flex-wrap gap-1.5">${[...topics].map(([n, c]) => `<span class="qz-chip ${c >= E.per_duel ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}">${esc(n)} · ${c}</span>`).join('')}</div>
              <details class="mt-2"><summary class="text-xs font-black text-indigo-700 cursor-pointer">Show the questions</summary><ol class="mt-2 grid gap-1 text-xs font-semibold text-slate-700 max-h-48 overflow-y-auto">${[...E.pool.values()].map(q => `<li class="flex gap-2"><span class="grow break-words">${esc(q.text) || '(picture question)'}</span><button type="button" data-rmq="${q.bank_id}" class="text-rose-600 font-black" aria-label="Remove">✕</button></li>`).join('')}</ol></details>`
              : '<p class="text-xs font-bold text-slate-400">Use at least twice as many questions as one duel uses, so every duel is different.</p>'}</div>
          <div><label class="qz-label">Who chooses the questions?</label>
            <div class="grid sm:grid-cols-2 gap-2">
              <label class="rounded-2xl border ${E.pick_mode === 'system' ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'} p-3 cursor-pointer"><input type="radio" name="pm" data-f="pick_mode" value="system" ${E.pick_mode === 'system' ? 'checked' : ''}> <b class="text-sm">The system</b><span class="block text-[11px] font-semibold text-slate-500">Draws random questions from the whole pool.</span></label>
              <label class="rounded-2xl border ${E.pick_mode === 'student' ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'} p-3 cursor-pointer"><input type="radio" name="pm" data-f="pick_mode" value="student" ${E.pick_mode === 'student' ? 'checked' : ''}> <b class="text-sm">The challenger picks a topic</b><span class="block text-[11px] font-semibold text-slate-500">The system draws randomly inside that topic. Topics with fewer questions than a duel uses are left out.</span></label></div></div>
          <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div><label class="qz-label">Questions per duel</label><select class="qz-input" data-f="per_duel">${[5, 10, 15].map(n => `<option ${n === E.per_duel ? 'selected' : ''}>${n}</option>`).join('')}${[5, 10, 15].includes(E.per_duel) ? '' : `<option selected>${E.per_duel}</option>`}</select></div>
            <div><label class="qz-label">Seconds per question</label><input type="number" class="qz-input" data-f="question_sec" min="5" max="300" value="${E.question_sec}"></div>
            <div><label class="qz-label">Hours to play, per pair</label><input type="number" class="qz-input" data-f="pair_hours" min="1" max="720" value="${E.pair_hours}"></div>
            <div><label class="qz-label">Challenges each may send</label><input type="number" class="qz-input" data-f="max_sent" min="1" max="50" value="${E.max_sent}"></div></div>
          <div class="grid md:grid-cols-2 gap-3">
            <div><label class="qz-label">Round opens (optional)</label><input type="datetime-local" class="qz-input" data-f="opens_at" value="${E.opens_at}"></div>
            <div><label class="qz-label">Round closes (deadline)</label><input type="datetime-local" class="qz-input" data-f="closes_at" value="${E.closes_at}"></div></div>
          <div class="grid sm:grid-cols-2 gap-3 items-end">
            <div><label class="qz-label">Colour theme</label><select class="qz-input" data-f="theme">${THEMES.map(([k, l]) => `<option value="${k}" ${k === E.theme ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="flex items-center gap-3">${QZ.switchHtml('data-f="live"', E.live, 'Allow "Play now" when both are online')}</div></div>
        </div>`;
      modal.el.querySelector('[data-hint]').textContent = rates ? `Students earn ${rates.play} XP for playing, ${rates.win} more for winning. You earn ${rates.teacher} XP per finished pair.` : '';
    };
    draw();
    form.addEventListener('input', e => {
      const f = e.target.dataset.f;
      if (!f || ['classPick', 'pick_mode', 'live', 'per_duel', 'theme'].includes(f)) return;
      E[f] = ['question_sec', 'pair_hours', 'max_sent'].includes(f) ? Number(e.target.value) : e.target.value;
    });
    form.addEventListener('change', e => {
      const f = e.target.dataset.f;
      if (!f) return;
      if (f === 'live') E.live = e.target.checked;
      else if (f === 'per_duel') E.per_duel = Number(e.target.value);
      else if (f === 'classPick' || f === 'pick_mode' || f === 'theme') E[f] = e.target.value;
      if (['classPick', 'pick_mode', 'per_duel'].includes(f)) draw();
    });
    form.addEventListener('click', e => {
      const add = e.target.closest('[data-addsec]');
      if (add) {
        const cls = audienceOptions.classes.find(c => c.name === E.classPick);
        const entry = { class: E.classPick, section: add.dataset.addsec, ...(cls && cls.sessions.length === 1 ? { session: cls.sessions[0] } : {}) };
        if (!E.sections.some(s => s.class === entry.class && s.section === entry.section)) E.sections.push(entry);
        return draw();
      }
      const rm = e.target.closest('[data-rmsec]');
      if (rm) { E.sections.splice(Number(rm.dataset.rmsec), 1); return draw(); }
      const rq = e.target.closest('[data-rmq]');
      if (rq) { E.pool.delete(Number(rq.dataset.rmq)); return draw(); }
      if (e.target.closest('[data-clear]')) { E.pool.clear(); return draw(); }
      if (e.target.closest('[data-pick]')) return pickQuestions(E, draw);
    });
    const save = (button, publish) => QZ.busy(button, async () => {
      try {
        const res = await api('save_round', { round: {
          id: E.id, title: E.title, audience: { sections: E.sections }, bank_ids: [...E.pool.keys()], pick_mode: E.pick_mode, per_duel: E.per_duel, question_sec: E.question_sec,
          pair_hours: E.pair_hours, max_sent: E.max_sent, live: E.live, theme: E.theme, opens_at: fromLocal(E.opens_at), closes_at: fromLocal(E.closes_at), publish,
        } });
        modal.close();
        QZ.toast(res.skipped ? `Saved. ${res.skipped} question${res.skipped === 1 ? ' was' : 's were'} left out (not usable).` : 'Saved.');
        await openRound(res.round.id);
      } catch (err) { QZ.fail(err); }
    });
    modal.foot.querySelector('[data-go]').addEventListener('click', e => save(e.currentTarget, true));
    const draft = modal.foot.querySelector('[data-draft]');
    if (draft) draft.addEventListener('click', e => save(e.currentTarget, false));
  }

  // The question bank, with the same filters as the quiz editor.
  async function pickQuestions(E, done) {
    const P = { scope: 'mine', filters: { class_name: '', subject: '', chapter: '', topic: '' }, search: '', tags: [], rows: [], allIds: [], total: 0, page: 0, picked: new Map(), canSeeAll: false, token: 0 };
    const modal = QZ.modal({
      id: 'chPickModal', title: 'Add questions from the bank', size: 'xl',
      html: '<div class="flex gap-1 overflow-x-auto mb-2" data-tabs></div><div class="flex flex-wrap gap-2 mb-2 [&>*]:flex-1 [&>*]:min-w-0 [&>*]:basis-[45%] md:[&>*]:basis-[22%]" data-filters></div><input type="search" class="qz-input mb-2" data-find placeholder="Search the questions…"><div class="flex items-center justify-between mb-2" data-head></div><ul class="grid gap-2" data-rows></ul><div class="text-center mt-3" data-more></div>',
      footer: '<span class="mr-auto text-xs font-black text-slate-500 qz-num" data-n></span><button type="button" class="qz-btn qz-btn-plain" data-x>Cancel</button><button type="button" class="qz-btn qz-btn-primary" data-go>Add to round</button>',
    });
    const $ = sel => modal.el.querySelector(sel);
    const count = () => { $('[data-n]').textContent = `${P.picked.size} selected`; };
    const tabs = () => {
      const list = [['mine', 'My questions'], ['shared', 'Shared by others']];
      if (P.canSeeAll) list.push(['all', 'All teachers']);
      $('[data-tabs]').innerHTML = list.map(([v, l]) => `<button type="button" data-scope="${v}" class="qz-tab ${P.scope === v ? 'on' : 'bg-slate-100'}">${l}</button>`).join('');
    };
    const rows = () => {
      $('[data-rows]').innerHTML = P.rows.map(q => {
        const have = E.pool.has(q.id);
        return `<li class="rounded-2xl border ${P.picked.has(q.id) ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'} p-3"><label class="flex gap-3 cursor-pointer">
          <input type="checkbox" class="qz-check w-5 h-5 accent-indigo-600" value="${q.id}" ${have ? 'disabled checked' : P.picked.has(q.id) ? 'checked' : ''} aria-label="Select this question">
          <div class="min-w-0 grow"><div class="flex flex-wrap gap-1 mb-1">${QZ.tagChips(q)}${have ? '<span class="qz-chip bg-slate-200 text-slate-600">Already in round</span>' : ''}</div>
          <p class="qz-font text-sm font-bold text-slate-800 break-words">${esc(q.text) || (q.media ? '▶ Video question' : '🖼 Picture question')}</p>
          <details class="mt-1"><summary class="text-[11px] font-black text-indigo-600 cursor-pointer">Show options</summary>${QZ.questionBody({ ...q, text: '' })}</details></div></label></li>`;
      }).join('') || '<li class="text-center text-xs font-bold text-slate-400 py-8">No questions here.</li>';
      const free = P.allIds.filter(i => !E.pool.has(i));
      $('[data-head]').innerHTML = P.total ? `<span class="text-xs font-bold text-slate-500 qz-num">${P.total} question${P.total === 1 ? '' : 's'}</span>${free.length ? `<button type="button" data-all class="text-xs font-black text-indigo-600 underline">Tick all ${Math.min(free.length, 500)}</button>` : ''}` : '';
      $('[data-more]').innerHTML = P.rows.length < P.total ? '<button type="button" data-load class="qz-btn qz-btn-plain">Show more</button>' : '';
      QZ.icons(); count();
    };
    const load = async more => {
      const token = ++P.token;
      if (!more) { P.page = 0; $('[data-rows]').innerHTML = '<li class="text-center py-8 text-indigo-500"><span class="qz-spin"></span></li>'; }
      try {
        const res = await QZ.api('list_bank_questions', { scope: P.scope, filters: P.filters, search: P.search, page: P.page, page_size: 30 });
        if (token !== P.token) return;
        P.rows = more ? P.rows.concat(res.questions) : res.questions;
        P.allIds = res.all_ids; P.total = res.total;
        P.rows.forEach(q => { if (P.picked.has(q.id)) P.picked.set(q.id, q); });
        rows();
      } catch (err) { QZ.fail(err); }
    };
    const filters = () => { $('[data-filters]').innerHTML = QZ.filterSelects(P.tags, P.filters); };
    const loadTags = async () => { try { const res = await QZ.api('get_bank_options', { scope: P.scope }); P.tags = res.tags; P.canSeeAll = res.can_see_all; tabs(); filters(); } catch (err) { QZ.fail(err); } };
    const find = QZ.debounce(v => { P.search = v; load(); }, 300);
    modal.body.addEventListener('input', e => { if (e.target.hasAttribute('data-find')) find(e.target.value.trim()); });
    modal.body.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.filter) { QZ.applyFilter(P.filters, t.dataset.filter, t.value, P.tags); filters(); load(); }
      else if (t.type === 'checkbox') { const id = Number(t.value); if (t.checked) P.picked.set(id, P.rows.find(q => q.id === id)); else P.picked.delete(id); t.closest('li').classList.toggle('border-indigo-500', t.checked); t.closest('li').classList.toggle('bg-indigo-50', t.checked); count(); }
    });
    modal.body.addEventListener('click', e => {
      const scope = e.target.closest('[data-scope]');
      if (scope) { P.scope = scope.dataset.scope; P.filters = { class_name: '', subject: '', chapter: '', topic: '' }; tabs(); loadTags().then(() => load()); }
      else if (e.target.closest('[data-all]')) { P.allIds.filter(i => !E.pool.has(i)).slice(0, 500).forEach(i => P.picked.set(i, P.rows.find(q => q.id === i) || null)); rows(); }
      else if (e.target.closest('[data-load]')) { P.page++; load(true); }
    });
    modal.foot.querySelector('[data-go]').addEventListener('click', e => QZ.busy(e.currentTarget, async () => {
      if (!P.picked.size) { QZ.toast('Tick the questions to add.', 'info'); return; }
      try {
        const full = await QZ.fetchBankQuestions([...P.picked.keys()]);
        full.forEach(q => E.pool.set(q.id, { bank_id: q.id, text: q.text, topic: q.topic, chapter: q.chapter }));
        modal.close(); done();
        QZ.toast(`${full.length} question${full.length === 1 ? '' : 's'} added.`);
      } catch (err) { QZ.fail(err); }
    }));
    tabs(); count();
    await loadTags();
    load();
  }

  QZ.challenge = { mount };
})();
