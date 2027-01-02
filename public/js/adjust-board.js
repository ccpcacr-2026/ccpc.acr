// Adjustment Board (Routine page): who is away -> why -> give each class to a free teacher, and the list of everything
// adjusted that day with Change and Remove on every line. Loaded when the Routine page opens for VP / Cord / Admin / Principal.
// app.js gives the data and the calls (ctx); this file only draws and asks. The phone screen is drawn separately.
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const low = s => String(s || '').trim().toLowerCase();
  const CAUSES = [
    ['leave', 'Leave', 'Away the whole day', 'All classes of the day go to other teachers. No class XP.'],
    ['early_leave', 'Early leave', 'Leaves from a period', 'The classes from that period on go to other teachers. No class XP for them.'],
    ['short_leave', 'Short leave', 'Away for some periods', 'Only the periods you tick go to other teachers. No class XP for them.'],
    ['duty_campus', 'Duty in campus', 'Busy with other work here', 'The classes still count for class XP, and the duty bonus is given.'],
    ['duty_outside', 'Duty outside campus', 'Sent out for work', 'The classes still count for class XP, and the duty bonus is given.'],
  ];
  const causeName = k => (CAUSES.find(c => c[0] === k) || [k, k || ''])[1];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const longDate = iso => { const d = new Date(iso + 'T00:00:00Z'); return isNaN(d) ? iso : `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };

  // ── what the board says about each teacher (plain data, also used by the tests) ──
  function model(board) {
    const adjs = board.adjustments || [], abss = board.absences || [], rows = board.rows || [];
    const awayAt = (sn, p) => abss.some(a => low(a.shortname) === low(sn) && (a.periods || []).includes(p));
    const split = v => { const i = String(v).indexOf(';'); return { cls: String(v).slice(0, i).trim(), subj: String(v).slice(i + 1).trim() }; };
    function teacher(sn) {
      const row = rows.find(r => low(r.shortname) === low(sn)) || { shortname: sn, periods: {} };
      const reasons = abss.filter(a => low(a.shortname) === low(sn));
      const lines = board.periods.map(p => {
        const adj = adjs.find(a => low(a.shortname) === low(sn) && a.period === p);
        if (adj) return { period: p, kind: awayAt(adj.coveredBy, p) ? 'again' : 'given', ...split(adj.originalClass), to: adj.coveredBy, lesson: adj.lesson, permanent: !!adj.permanent };
        const v = String((row.periods || {})[p] || '');
        if (!v) return null;
        if (/^(postponed|exam)$/i.test(v)) return { period: p, kind: 'notheld', why: v };
        if (!v.includes(';')) return null;
        const c = split(v);
        if (/\(free\)\s*$/i.test(c.subj)) return { period: p, kind: 'notheld', why: 'Not running today', cls: c.cls, subj: c.subj.replace(/\s*\(free\)\s*$/i, '') };
        const own = adjs.find(a => low(a.coveredBy) === low(sn) && a.period === p);
        // a class taken for somebody else: if this teacher is away now, it is that teacher's adjustment that must change
        if (own) return { period: p, kind: awayAt(sn, p) ? 'takenAway' : 'taken', ...split(own.originalClass), from: own.shortname };
        return { period: p, kind: !reasons.length ? 'noReason' : awayAt(sn, p) ? 'need' : 'stays', ...c };
      }).filter(Boolean);
      const need = lines.filter(l => ['need', 'again', 'takenAway'].includes(l.kind)).length, done = lines.filter(l => l.kind === 'given').length;
      return { shortname: row.shortname, reasons, lines, need, done, total: need + done };
    }
    const seen = new Map();
    [...abss, ...adjs.filter(a => !a.permanent)].forEach(a => { if (!seen.has(low(a.shortname))) seen.set(low(a.shortname), a.shortname); });
    const away = [...seen.values()].map(teacher);
    const list = adjs.map(a => ({ ...a, ...split(a.originalClass), again: awayAt(a.coveredBy, a.period) }))
      .sort((a, b) => board.periods.indexOf(a.period) - board.periods.indexOf(b.period) || a.cls.localeCompare(b.cls, undefined, { numeric: true }));
    // what each teacher on duty is doing, with the periods and the time
    const duties = abss.filter(a => /^duty_/.test(a.cause)).map(a => ({ shortname: a.shortname, cause: a.cause, text: String(a.description || '').trim(), periods: a.periods || [], time: a.time_from || a.time_to ? `${a.time_from || ''}–${a.time_to || ''}` : '', given: adjs.filter(x => low(x.shortname) === low(a.shortname)).length }));
    return { teacher, away, list, duties, waiting: away.reduce((n, t) => n + t.lines.filter(l => l.kind === 'need' || l.kind === 'again').length, 0) + list.filter(a => a.permanent && a.again && !seen.has(low(a.shortname))).length };
  }

  // One free teacher for each waiting class: the best of the list who was not already suggested for another class.
  // picks = what the person chose by hand ('' = not now); those always win. A hand pick that is no longer free is dropped.
  function suggest(periods, options, picks) {
    const used = new Set(), out = {}, free = p => (options[p] || []).map(o => o.shortname);
    periods.forEach(p => { if (picks[p] === '' || (picks[p] && free(p).includes(picks[p]))) { out[p] = picks[p]; if (picks[p]) used.add(picks[p]); } });
    periods.forEach(p => { if (p in out) return; const l = free(p), best = l.find(s => !used.has(s)) || l[0] || ''; out[p] = best; if (best) used.add(best); });
    return out;
  }

  // Codes with no person behind them (a vacant post, or a wrong code in the routine) are offered last, never as the best choice.
  const people = (list, nameOf) => [...list.filter(o => nameOf(o.shortname)), ...list.filter(o => !nameOf(o.shortname))];
  // Colour of a count: under 3 green, 3 violet, over 3 red.
  const level = n => (n > 3 ? 'hi' : n === 3 ? 'mid' : 'lo');

  const CSS = `
.ab{color:#0f172a;font-size:14px}.ab *{box-sizing:border-box}.ab button,.abm button{font-family:inherit;cursor:pointer}
.ab-b{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1.5px solid #94a3b8;background:#fff;color:#0f172a;border-radius:10px;padding:0 12px;min-height:38px;font-size:12.5px;font-weight:800;white-space:nowrap}
.ab-b:hover{border-color:#1d4ed8;background:#eff6ff}.ab-b.go{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.ab-b.go:hover{background:#1e40af}
.ab-b.red{color:#b91c1c;border-color:#fca5a5}.ab-b.red:hover{background:#fef2f2;border-color:#b91c1c}.ab-b.stop{background:#b91c1c;border-color:#b91c1c;color:#fff}.ab-b[disabled]{opacity:.45;cursor:default}
.ab-b:focus-visible,.ab-t:focus-visible,.ab-o:focus-visible{outline:3px solid #93c5fd;outline-offset:1px}
.ab-head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}.ab-head h3{font-size:19px;font-weight:900;margin:0}
.ab-sum{font-size:13px;font-weight:700;color:#475569;margin-top:2px}.ab-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ab-warn{margin-top:12px;background:#fffbeb;border:1.5px solid #fcd34d;border-radius:12px;padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;font-size:13px;font-weight:700;color:#78350f}
.ab-cols{display:grid;grid-template-columns:300px minmax(0,1fr);gap:18px;margin-top:16px}
.ab-st{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:900;margin:0 0 8px}.ab-n{width:24px;height:24px;border-radius:99px;background:#0f172a;color:#fff;font-size:12px;display:inline-flex;align-items:center;justify-content:center;flex:none}
.ab-t{width:100%;text-align:left;border:1.5px solid #cbd5e1;background:#fff;border-radius:12px;padding:0 11px;margin-bottom:6px;display:block;min-height:42px}.ab-t.on{border-color:#1d4ed8;background:#eff6ff;box-shadow:0 0 0 1px #1d4ed8}
.ab-t b{display:block;font-size:13.5px;font-weight:900;overflow-wrap:anywhere}.ab-t span{font-size:12px;font-weight:700;color:#475569}
.ab-p{display:inline-block;border-radius:99px;padding:2px 9px;font-size:11.5px!important;font-weight:900!important}.ab-p.ok{background:#d1fae5;color:#065f46!important}.ab-p.wait{background:#ffedd5;color:#9a3412!important}.ab-p.mute{background:#f1f5f9;color:#475569!important}
.ab select,.ab input,.abm select,.abm input,.abm textarea{width:100%;border:1.5px solid #94a3b8;border-radius:10px;padding:8px 10px;min-height:44px;font:inherit;font-size:14px;font-weight:700;background:#fff;color:#0f172a}
.ab-who{border:1.5px solid #e2e8f0;border-radius:14px;padding:14px;background:#f8fafc}
.ab-why{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.ab-o{border:1.5px solid #94a3b8;background:#fff;border-radius:12px;padding:9px 11px;text-align:left;min-height:54px}.ab-o:hover,.ab-o.on{border-color:#1d4ed8;background:#eff6ff}
.ab-o b{display:block;font-size:13px;font-weight:900}.ab-o span{font-size:11.5px;font-weight:700;color:#475569}
.ab-c{display:flex;gap:10px;align-items:center;border:1.5px solid #e2e8f0;background:#fff;border-radius:10px;padding:4px 6px 4px 11px;margin-bottom:5px;min-height:50px}.ab-c .p{width:118px;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ab-c .k{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ab-c .a{flex:none;display:flex;gap:6px;align-items:center}
.ab-c.need{border-color:#fb923c;background:#fff7ed}.ab-c.given{border-color:#6ee7b7;background:#f0fdf4}.ab-c.off{background:#f8fafc;color:#64748b}
.ab-c .p{font-weight:900;font-size:13px}.ab-c .p small{font-size:11px;font-weight:700;color:#64748b}.ab-c .k{font-weight:900;font-size:13.5px;overflow-wrap:anywhere}.ab-c .k small{margin-left:6px;color:#64748b;font-size:12px;font-weight:700;color:#475569}
.ab-to{color:#047857;font-weight:900}.ab-all{margin-top:20px;border-top:1.5px solid #e2e8f0;padding-top:16px}
.ab-tb{width:100%;border-collapse:collapse;font-size:13px}.ab-tb th{text-align:left;font-size:11.5px;font-weight:900;color:#475569;padding:6px 8px;border-bottom:2px solid #cbd5e1}.ab-tb td{padding:4px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;vertical-align:middle}
.ab-bulk{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0 0 10px;font-size:12.5px;font-weight:700;color:#475569}.ab-bulk span{flex:1;min-width:190px}.ab-bulk .ab-b{min-height:44px;font-size:13.5px}
.ab-s{width:330px;max-width:100%;min-height:42px;border:1.5px solid #94a3b8;background:#fff;border-radius:10px;padding:0 10px;display:flex;align-items:center;gap:6px;color:#0f172a;text-align:left}.ab-s:hover{border-color:#1d4ed8;background:#eff6ff}.ab-s:focus-visible{outline:3px solid #93c5fd}.ab-m .ab-s{width:auto;flex:1;min-width:0;min-height:44px}.ab-m .ab-1 .ab-b{min-height:44px;flex:none}
.ab-l{display:flex;align-items:center;gap:6px;width:100%;border:0;border-bottom:1px solid #e2e8f0;background:#fff;padding:0 8px;min-height:42px;text-align:left;color:#0f172a}.ab-l:hover{background:#eff6ff}.ab-l.on{background:#dbeafe;box-shadow:inset 3px 0 0 #1d4ed8}.ab-l:focus-visible{outline:3px solid #93c5fd;outline-offset:-3px}
.ab-cd{flex:1 0 auto;font-size:11.5px;font-weight:800;color:#475569}.ab-nm{flex:0 1 auto;min-width:0;font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ab-k{flex:none;display:inline-flex;gap:7px;font-size:10px;font-weight:800;white-space:nowrap}.ab-k i{font-style:normal}.ab-k b{font-size:12px;font-weight:900;margin-left:2px}
.ab-k .row{color:#7c3aed}.ab-k .adj{color:#047857}.ab-k .day{color:#1d4ed8}.ab-k .lo{color:#047857}.ab-k .mid{color:#7c3aed}.ab-k .hi{color:#dc2626}
.ab-g{flex:none;font-size:10px;font-weight:900;border-radius:6px;padding:1px 5px}.ab-g.best{background:#d1fae5;color:#065f46}.ab-g.sub{background:#dbeafe;color:#1e40af}.ab-g.nobody{background:#f1f5f9;color:#475569}
.ab-s.given{border-color:#34d399;color:#065f46}.ab-s.again{border-color:#fb923c;color:#c2410c}.ab-s .ab-x{margin-left:auto;flex:none}
.abd{position:fixed;z-index:97;background:#fff;border:1.5px solid #64748b;border-radius:12px;box-shadow:0 18px 44px rgba(15,23,42,.28);display:flex;flex-direction:column;overflow:hidden;color:#0f172a}.abd input{border:0;border-bottom:1.5px solid #e2e8f0;padding:0 12px;min-height:42px;font:inherit;font-size:14px;font-weight:700;outline:none;width:100%;flex:none}
.abd .ab-key{margin:0;padding:5px 10px;border-bottom:1px solid #e2e8f0;flex:none}.abd [data-l]{overflow-y:auto;min-height:0;flex:1}.abd .ab-none{border:0}
.ab-1{display:flex;align-items:center;gap:8px;min-width:0}.ab-1>.g{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ab-t .ab-1 b{display:inline}
.ab-pills{display:flex;flex-wrap:wrap;gap:6px}.ab select.ab-why1{width:auto;min-height:38px;padding:4px 10px;font-size:13px}
.ab-key{font-size:11px;font-weight:700;color:#64748b;margin:8px 0 4px}
.ab-none{border:1.5px dashed #cbd5e1;border-radius:12px;padding:16px;text-align:center;font-weight:700;color:#64748b;font-size:13px}
.ab-tabs{display:flex;gap:6px;margin:14px 0 12px}.ab-tabs button{flex:1;border:1.5px solid #94a3b8;background:#fff;border-radius:10px;min-height:44px;font-size:13px;font-weight:900}.ab-tabs button.on{background:#0f172a;border-color:#0f172a;color:#fff}
.ab-m{border:1.5px solid #e2e8f0;border-radius:12px;padding:8px 10px;margin-bottom:8px;background:#fff}.ab-m.need{border-color:#fb923c;background:#fff7ed}.ab-m.given{border-color:#6ee7b7;background:#f0fdf4}.ab-m.off{background:#f8fafc;color:#64748b}
.ab-m .l1{font-size:12px;font-weight:800;color:#475569}.ab-m .l2{font-size:15px;font-weight:900;margin:1px 0;overflow-wrap:anywhere}.ab-m .ab-row{margin-top:8px}.ab-m .ab-row .ab-b{flex:1;min-height:44px}
.abm{position:fixed;inset:0;z-index:96;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:16px}
.abm>div{background:#fff;border-radius:18px;width:100%;max-width:470px;max-height:90vh;display:flex;flex-direction:column;color:#0f172a;box-shadow:0 24px 60px rgba(0,0,0,.3)}
.abm h4{font-size:17px;font-weight:900;margin:0}.abm .h{padding:18px 20px 10px}.abm .h p{font-size:13px;font-weight:700;color:#475569;margin:3px 0 0}.abm .c{padding:2px 20px 14px;overflow-y:auto;min-height:0;flex:1}
.abm .f{padding:12px 20px;border-top:1.5px solid #e2e8f0;display:flex;gap:8px;justify-content:flex-end;padding-bottom:max(12px,env(safe-area-inset-bottom))}.abm .f .ab-b{min-height:46px;white-space:normal}
.abm .e{color:#b91c1c;font-size:13px;font-weight:800;margin-top:8px}.abm label{display:block;font-size:12.5px;font-weight:800;color:#334155;margin:10px 0 4px}
.abm .tk{display:flex;align-items:center;gap:9px;border:1.5px solid #cbd5e1;border-radius:10px;padding:0 11px;min-height:44px;margin:0 0 6px;font-size:13px}.abm .tk input{width:18px;height:18px;min-height:0;flex:none;padding:0;accent-color:#1d4ed8}
.ab .ab-b{min-height:30px;padding:0 9px;font-size:11.5px;border-width:1px;border-radius:8px}.ab .ab-head h3{font-size:16px}.ab .ab-sum{font-size:12px}.ab .ab-st{font-size:12.5px;margin-bottom:6px;gap:6px}.ab .ab-n{width:19px;height:19px;font-size:10.5px;background:#4338ca}
.ab .ab-cols{grid-template-columns:270px minmax(0,1fr);gap:14px;margin-top:12px}.ab .ab-who{padding:11px;border-width:1px;border-radius:12px}.ab .ab-t{min-height:34px;border-width:1px;border-radius:9px;padding:0 9px;margin-bottom:5px}.ab .ab-t .ab-nm{font-size:12.5px;font-weight:800;color:#0f172a}.ab .ab-t .ab-cd{font-size:11px;font-weight:800;color:#64748b}
.ab #abAdd{min-height:34px;padding:4px 9px;font-size:12.5px;border-width:1px;border-radius:9px}.ab select.ab-why1{min-height:30px;font-size:12px;border-width:1px;border-radius:8px;padding:2px 8px}
.ab .ab-c{min-height:38px;padding:3px 5px 3px 10px;margin-bottom:4px;border-width:1px;border-radius:9px;gap:8px}.ab .ab-c .p{width:100px;font-size:12px}.ab .ab-c .p small{font-size:10.5px}.ab .ab-c .k{font-size:12.5px}.ab .ab-c .k small{font-size:11px}
.ab .ab-s{width:270px;min-height:30px;border-width:1px;border-radius:8px;padding:0 8px;gap:5px}.ab .ab-s.given,.ab .ab-s.again{width:215px}.ab .ab-nm,.abd .ab-nm{font-size:12px}.ab .ab-cd,.abd .ab-cd{font-size:10.5px}.ab .ab-s .ab-k{gap:5px}.ab-k{font-size:9px;gap:6px}.ab-k b{font-size:11px}
.ab .ab-p{font-size:10.5px!important;padding:1px 7px}.ab .ab-all{margin-top:14px;padding-top:12px;border-top-width:1px}.ab-tb{font-size:12px}.ab-tb th{font-size:10.5px;padding:4px 8px}.ab-tb td{padding:3px 8px}.ab .ab-bulk{margin-bottom:7px;font-size:11.5px}.ab .ab-bulk .ab-b{min-height:32px;font-size:12px}
.abd{border-width:1px;border-radius:10px}.abd input{min-height:34px;font-size:12.5px}.abd .ab-l{min-height:32px}.abd .ab-key{font-size:10px;padding:3px 9px}.ab .ab-none{padding:11px;font-size:12px}
.ab{container-type:inline-size}@container (max-width:860px){.ab .ab-cols{grid-template-columns:minmax(0,1fr)}}.ab-tb td{white-space:nowrap}.ab-tb td:nth-child(2),.ab-tb td:nth-child(3){max-width:0;width:34%;overflow:hidden;text-overflow:ellipsis}.ab-tb td:nth-child(3){width:28%}.ab .ab-tb td.ab-to{width:1%!important}
.ab-dt{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid #bfdbfe;background:#f8fbff;border-radius:9px;padding:5px 10px;min-height:34px;margin-bottom:4px;font-size:12px;font-weight:700;color:#0f172a}.ab-dt:hover{border-color:#1d4ed8}.ab-dt:focus-visible{outline:3px solid #93c5fd}.ab-dt .nm{width:200px;flex:none}.ab-dt .ty{width:94px;flex:none;font-weight:800}.ab-dt .tx{flex:1;min-width:0;overflow-wrap:anywhere}.ab-dt .wh{flex:none;color:#4338ca;font-weight:800;font-size:11.5px}
.ab-dt.ph{display:block;padding:7px 10px;margin-bottom:6px}.ab-dt.ph .tx,.ab-dt.ph .wh{display:block;margin-top:2px}.ab-dt.ph .ab-cd{flex:1 0 auto}
.ab .per{color:#4338ca}.ab .cls{color:#0f172a}.ab .sub{color:#0e7490}.ab .off .per,.ab .off .cls,.ab .off .sub{color:#64748b}.ab .c-leave{color:#be123c}.ab .c-early_leave{color:#c2410c}.ab .c-short_leave{color:#a16207}.ab .c-duty_campus{color:#1d4ed8}.ab .c-duty_outside{color:#7c3aed}
@media(max-width:767px){.ab .ab-b,.ab .ab-m .ab-s,.ab .ab-m .ab-1 .ab-b,.ab select.ab-why1,.ab #abAdd{min-height:36px}.ab .ab-t{min-height:40px}.ab .ab-m{padding:6px 9px;margin-bottom:6px;border-width:1px;border-radius:10px}.ab .ab-m .ab-s,.ab .ab-m .ab-s.given,.ab .ab-m .ab-s.again{width:auto;flex:1}.ab .ab-tabs{margin:9px 0}.ab .ab-tabs button{min-height:36px;font-size:12px;border-width:1px}.abd .ab-l{min-height:38px}.abd input{min-height:38px;font-size:16px}.ab .ab-bulk .ab-b{min-height:40px;flex:1}}
.ab-days{display:flex;gap:6px;overflow-x:auto;margin-bottom:10px;padding-bottom:2px;scrollbar-width:thin}.ab-days button{flex:none;min-height:32px;border:1px solid #94a3b8;background:#fff;color:#0f172a;border-radius:99px;padding:0 12px;font-size:12px;font-weight:800;white-space:nowrap}.ab-days button.on{background:#1d4ed8;border-color:#1d4ed8;color:#fff}.ab-days button.add{border-style:dashed;color:#1d4ed8}.ab-days small{font-size:10.5px;opacity:.85}.ab-days button:focus-visible{outline:3px solid #93c5fd}
.abm .ab-dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:5px;max-height:44vh;overflow-y:auto}.abm .ab-dl .tk{min-height:36px;margin:0;padding:0 9px;font-size:12.5px}.abm .ab-dl .tk.done{background:#f0fdf4;color:#047857}.abm .ab-dl .ab-none{grid-column:1/-1}.abm .ab-dl.pm{grid-template-columns:repeat(auto-fill,minmax(190px,1fr));max-height:36vh}.abm .ab-dl .per{color:#4338ca}.abm .ab-dl small{font-size:11px;font-weight:700;color:#475569}
.ab-p.perm{background:#ede9fe;color:#5b21b6!important}.ab-pm{display:flex;align-items:center;gap:10px;border:1px solid #ddd6fe;background:#faf5ff;border-radius:9px;padding:3px 6px 3px 10px;min-height:36px;margin-bottom:4px;font-size:12px;font-weight:700}.ab-pm .per{flex:none;width:64px;font-weight:900}.ab-pm .g,.ab-pm .w{flex:1;min-width:0;overflow-wrap:anywhere}.ab-pm .g{font-weight:800}.ab-pm small{flex:none;color:#475569;font-size:11px}.ab-pm.ph{flex-wrap:wrap;gap:3px 8px;padding:7px 9px}.ab-pm.ph .per{width:auto}.ab-pm.ph .w{flex:1 0 100%}.ab-pm.ph small{flex:1}
.ab,.abm,.abd{font-family:"Segoe UI",Roboto,"Noto Sans",Arial,sans-serif}.ab .ab-head h3{font-size:18px;font-weight:700}.ab .ab-sum{font-size:13px;font-weight:600}
.ab .ab-cd,.abd .ab-cd{flex:none;min-width:40px;text-align:center;background:#e2e8f0;color:#0f172a;border-radius:6px;padding:2px 6px;font-size:12px;font-weight:700;line-height:1.3;display:inline-block}.ab .ab-nm,.abd .ab-nm{flex:1 1 auto;font-size:13.5px;font-weight:600;color:#0f172a}
.ab .ab-st{font-size:14px;font-weight:700;color:#0f172a;gap:8px}.ab .ab-n{width:22px;height:22px;font-size:12px;font-weight:700}.ab .ab-n.s1{background:#be123c}.ab .ab-n.s2{background:#b45309}.ab .ab-n.s3{background:#047857}
.ab .ab-cols{grid-template-columns:300px minmax(0,1fr)}.ab .ab-t{padding:7px 10px;border-left:4px solid #cbd5e1}.ab .ab-t .ab-cd,.ab .ab-tt .ab-cd,.ab .ab-cd.aw{background:#ffe4e6;color:#9f1239}.ab .ab-t .ab-nm{font-size:14px;font-weight:600;white-space:normal;overflow:visible;line-height:1.25}
.ab .ab-t.on{background:#fff1f2;border-color:#be123c;box-shadow:0 0 0 1px #be123c}.ab .ab-t:hover{border-color:#be123c}.ab .ab-t .ab-2{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:5px}
.ab .ab-cd.to{background:#047857;color:#fff}.ab .ab-pm .w{flex:2;line-height:1.7}.ab .ab-rs{font-size:12px;font-weight:600;border-radius:6px;padding:1px 7px;background:#f1f5f9}.ab .ab-rs.c-leave{background:#ffe4e6;color:#9f1239}.ab .ab-rs.c-early_leave{background:#ffedd5;color:#9a3412}.ab .ab-rs.c-short_leave{background:#fef3c7;color:#854d0e}.ab .ab-rs.c-duty_campus{background:#dbeafe;color:#1e40af}.ab .ab-rs.c-duty_outside{background:#ede9fe;color:#5b21b6}
.ab .ab-p{font-size:12px!important;font-weight:700!important}.ab .ab-who{background:#fff;border-color:#cbd5e1}.ab .ab-tt{font-size:17px}.ab .ab-tt b{font-weight:700;margin:0 6px}.ab .ab-tt .ab-cd{font-size:13px}
.ab .ab-c{min-height:44px;border-left-width:4px;gap:12px}.ab .ab-c.given{background:#fff;border-color:#a7f3d0;border-left-color:#047857}.ab .ab-c.need{border-left-color:#ea580c}.ab .ab-c .p{width:112px;font-size:14px;font-weight:700}.ab .ab-c .p small{font-size:12px;font-weight:500}.ab .ab-c .k{font-size:14px;font-weight:500}.ab .ab-c .k small{font-size:12px;font-weight:500}
.ab .per{color:#0f172a}.ab .cls{font-weight:700}.ab .sub{color:#334155;font-weight:500}.ab-ar{flex:none;font-size:17px;font-weight:700;color:#047857}
.ab .ab-s{width:360px;min-height:34px}.ab .ab-s.given,.ab .ab-s.again{width:290px}.ab .ab-s.given{background:#ecfdf5;border-color:#6ee7b7}.ab .ab-s.given .ab-cd{background:#047857;color:#fff}.ab .ab-s.again .ab-cd{background:#c2410c;color:#fff}.ab-k{font-size:10px;font-weight:600}
.ab-own{margin:8px 0 0;font-size:12.5px;font-weight:600;color:#475569;line-height:1.9}.ab-own span{display:inline-block;background:#f1f5f9;color:#334155;border-radius:6px;padding:0 7px;margin-left:5px;font-weight:500;line-height:1.7}.ab-own b{font-weight:700}
.ab .ab-tb{font-size:13px}.ab .ab-tb th{font-size:12px;font-weight:700;color:#334155;background:#f1f5f9}.ab .ab-tb th.aw{color:#9f1239}.ab .ab-tb th.to{color:#047857}.ab .ab-tb td{font-weight:500;padding:4px 8px}.ab .ab-tb td .nm{font-weight:600}.ab .ab-tb td:nth-child(2),.ab .ab-tb td:nth-child(3){white-space:normal;overflow:visible;width:30%;line-height:1.5}.ab .ab-tb td:nth-child(3){width:38%}.ab .ab-b{font-weight:600;font-size:12.5px}
.ab-dt{font-weight:500;border-color:#cbd5e1;background:#fff}.ab .ab-dt .nm{width:250px}.ab .ab-dt .ab-1.nm .ab-nm{font-size:13px}.ab-dt .wh{color:#334155;font-weight:600}.ab-pm{font-weight:500}.ab-pm .g{font-weight:500}.ab-key,.ab .ab-bulk{font-weight:500}
@media(max-width:767px){.ab .ab-m .ab-s,.ab .ab-m .ab-s.given,.ab .ab-m .ab-s.again{width:auto;flex:1}.ab .ab-m{border-left-width:4px}.ab .ab-m.given{background:#fff;border-left-color:#047857}.ab .ab-m.need{border-left-color:#ea580c}.ab .ab-m .ab-1 .g{font-size:14px!important;font-weight:500!important}.ab .ab-m .per{font-size:14px!important}.ab .ab-dt.ph .ab-cd{flex:none}.ab .ab-k{gap:4px}}
@media(max-width:767px){.ab-days button{min-height:36px}.abm{align-items:flex-end;padding:0}.abm>div{border-radius:20px 20px 0 0;max-width:none;max-height:92vh}.abm .f .ab-b{flex:1}}`;

  let S = null;   // the board on screen

  function mount(el, ctx) {
    if (!document.getElementById('abCss')) { const st = document.createElement('style'); st.id = 'abCss'; st.textContent = CSS; document.head.appendChild(st); }
    S = { el, ctx, board: null, pick: null, tab: 'away', busy: new Set(), key: '', opts: {}, picks: {} };
    el.classList.add('ab');
    el.onclick = click;
    el.onchange = e => {
      const w = e.target.closest('[data-why]');
      if (w) { const sn = w.dataset.why, c = w.value; paint(true); if (c === 'leave') saveReason(sn, { cause: 'leave', periods: [] }); else reasonBox(sn, c); return; }
      if (e.target.id === 'abAdd' && e.target.value) { S.pick = e.target.value; paint(true); } };
    el.innerHTML = '<div class="ab-none">Loading the board…</div>';
  }
  // New data from the server (also every few seconds): drawn again only when something changed.
  function update(board) {
    if (!S) return;
    if (S.want && board && !board.error && board.isoDate !== S.want && !S.gone) { S.gone = true; S.ctx.day(S.want); return; }   // an answer for the day before
    S.want = ''; S.gone = false; S.el.style.opacity = '';
    // names picked for one day must not be carried to another
    if (S.board && board && S.board.isoDate !== board.isoDate) { S.picks = {}; S.opts = {}; S.pick = null; }
    S.board = board; paint(false);
  }
  // Another ready day. It opens with no teacher chosen, so anybody can be picked.
  function openDay(iso) {
    if (S.busy.size) { S.ctx.toast('Saving. Try again in a moment.', 'info'); return; }
    if (ready() && iso === S.board.isoDate) return;
    S.want = iso; S.gone = false; S.el.style.opacity = '.55'; S.el.querySelectorAll('[data-act="day"]').forEach(x => x.classList.toggle('on', x.dataset.d === iso));
    S.ctx.day(iso);
  }
  const shortDate = iso => { const d = new Date(iso + 'T00:00:00Z'); return `${DAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`; };
  const dayStrip = (b, inner) => `<div class="ab-days" role="group" aria-label="Days">${(b.days && b.days.length ? b.days : [b.isoDate]).map(d => `<button type="button" data-act="day" data-d="${d}" class="${d === b.isoDate ? 'on' : ''}" aria-pressed="${d === b.isoDate}">${shortDate(d)}${d === S.ctx.today() ? ' <small>Today</small>' : ''}</button>`).join('')}${S.ctx.readOnly || inner ? '' : '<button type="button" class="add" data-act="adddays">+ Add days</button>'}</div>`;

  const name = sn => S.ctx.nameOf(sn) || '';
  const who = sn => name(sn) ? `${esc(name(sn))} (${esc(sn)})` : esc(sn);
  const btn = (act, txt, cls, data) => `<button type="button" class="ab-b ${cls || ''}" data-act="${act}" ${Object.entries(data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${txt}</button>`;
  const ready = () => !!(S.board && !S.board.error);

  function paint(force) {
    const b = S.board, c = S.ctx, ro = c.readOnly || !!(b && b.isoDate < c.today()), phone = c.phone();   // a passed day can only be looked at
    const key = JSON.stringify([b, S.pick, S.tab, [...S.busy], phone, c.today(), S.picks]);
    // a list that is open must not close under the finger
    if (!force && (key === S.key || (document.activeElement && document.activeElement.tagName === 'SELECT' && S.el.contains(document.activeElement)))) return;
    S.key = key; steps();
    if (!b) { S.el.innerHTML = '<div class="ab-none">Loading the board…</div>'; return; }
    if (b.error) {
      S.el.innerHTML = `<div class="ab-head"><h3>Adjustments</h3></div><div class="ab-none" style="margin-top:12px">${/set up/i.test(b.error) ? 'No day is ready yet.' : esc(b.error)}${ro || !/set up/i.test(b.error) ? '' : `<div style="margin-top:10px">${btn('adddays', 'Get days ready', 'go')}</div>`}</div>`;
      return;
    }
    const m = model(b);
    S.el.innerHTML = phone ? phoneHtml(b, m, ro) : deskHtml(b, m, ro);
    if (S.pick && !ro) loadOptions(m.teacher(S.pick));
  }
  // The free teachers of every waiting class of the chosen teacher. Asked again only when the day has changed.
  const waitingOf = t => t.lines.filter(l => l.kind === 'need' && !S.busy.has(low(t.shortname) + '|' + l.period)).map(l => l.period);
  const dayKey = () => JSON.stringify([S.board.isoDate, S.board.adjustments.map(a => [a.shortname, a.period, a.coveredBy]), S.board.absences.map(a => [a.shortname, a.periods])]);
  function loadOptions(t) {
    const k = low(t.shortname), need = waitingOf(t), me = S, stamp = dayKey(), had = S.opts[k];
    if (!need.length || S.busy.size || (had && had.stamp === stamp && need.every(p => p in had.of || had.loading))) return;
    const now = me.opts[k] = { stamp, loading: true, failed: false, of: had ? had.of : {} };
    Promise.all(need.map(p => me.ctx.options(p, t.shortname, me.board.isoDate).then(r => [p, people((r && r.options) || [], name)]))).then(l => { now.of = Object.fromEntries(l); })
      .catch(() => { now.failed = true; need.forEach(p => { now.of[p] = now.of[p] || []; }); })
      .then(() => { now.loading = false; if (S === me && me.opts[k] === now && low(me.pick) === k) paint(true); });
  }
  const choices = t => { const o = S.opts[low(t.shortname)]; return o ? suggest(waitingOf(t).filter(p => p in o.of), o.of, S.picks[low(t.shortname)] || {}) : {}; };
  function chooser(t, p, cls) {
    const o = S.opts[low(t.shortname)], list = o && o.of[p];
    if (!list) return '<span style="font-size:12.5px;font-weight:700;color:#64748b">Looking for free teachers…</span>';
    if (!list.length) return `<span style="font-size:12.5px;font-weight:800;color:#c2410c">${o.failed ? 'Could not load the teachers' : 'No teacher is free'}</span>`;
    const x = list.find(o => o.shortname === choices(t)[p]);
    return `<button type="button" class="ab-s" data-act="choose" data-sn="${esc(t.shortname)}" data-p="${esc(p)}" aria-label="Teacher for ${esc(p)}, ${esc(cls)}: ${x ? who(x.shortname) : 'not now'}. Press to change">${x ? `${nameHtml(x.shortname)}${counts(x)}` : '<span class="ab-nm" style="color:#64748b;flex:1">Not now</span>'}<span aria-hidden="true">▾</span></button>`;
  }
  // "Row 2 · Adj 0 · Today 3": each kind has its own colour, and the number shows how heavy it is.
  const counts = x => `<span class="ab-k">${[['row', 'Row', x.inARow, 'classes in a row with this one'], ['adj', 'Adj', x.given, 'adjustments taken so far'], ['day', 'Today', x.inADay, 'classes this day']].map(([c, n, v, h]) => `<i class="${c}" title="${v} ${h}">${n}<b class="${level(v)}">${v}</b></i>`).join('')}</span>`;
  // The full name may be cut on a narrow screen, the short code never.
  const nameHtml = sn => `<span class="ab-cd">${esc(sn)}</span><span class="ab-nm" title="${who(sn)}">${esc(name(sn))}</span>`;
  const teacherLine = (x, best, on) => `<button type="button" class="ab-l ${on ? 'on' : ''}" data-s="${esc(x.shortname)}" aria-pressed="${!!on}">${nameHtml(x.shortname)}${best ? '<span class="ab-g best">Best</span>' : ''}${x.partner ? '<span class="ab-g sub" title="Teaches this subject in this class">Sub</span>' : ''}${name(x.shortname) ? '' : '<span class="ab-g nobody" title="This code has no person in the system">No person</span>'}${counts(x)}</button>`;
  // A class that is given: the teacher's name is the dropdown itself, picking another name changes it at once.
  const holder = (sn, p, to, again) => `<button type="button" class="ab-s ${again ? 'again' : 'given'}" data-act="swap" data-sn="${esc(sn)}" data-p="${esc(p)}" data-old="${esc(to)}" aria-haspopup="listbox" aria-label="${who(to)} has this class. Press to change the teacher"><span aria-hidden="true">${again ? '!' : '✓'}</span>${nameHtml(to)}${again ? '<span class="ab-g" style="background:#ffedd5;color:#9a3412">Away too</span>' : ''}<span class="ab-x" aria-hidden="true">▾</span></button>`;
  // Give every class that has a teacher chosen, one after the other, so each one is checked against the one before it.
  function giveAll() {
    const t = model(S.board).teacher(S.pick), me = S, iso = S.board.isoDate, k = low(t.shortname), list = Object.entries(choices(t)).filter(x => x[1]);
    if (!list.length) return;
    list.forEach(([p]) => me.busy.add(k + '|' + p)); paint(true);
    const bad = []; let ok = 0;
    list.reduce((q, [p, to]) => q.then(() => me.ctx.call('submitClassAdjustment', [t.shortname, p, to, '', iso]))
      .then(r => { if (r && r.success) ok++; else bad.push(`${p}: ${(r && r.message) || 'not saved'}`); }, () => { bad.push(`${p}: no connection`); }), Promise.resolve())
      .then(() => {
        list.forEach(([p]) => me.busy.delete(k + '|' + p)); delete me.picks[k]; delete me.opts[k];
        me.ctx.toast(bad.length ? `${ok} given. Not given: ${bad.join(' · ')}` : `${ok} class${ok === 1 ? '' : 'es'} given. The teachers get a notice.`, bad.length ? 'error' : 'success');
        me.ctx.reload(); if (S === me) paint(true);
      });
  }

  const sumText = m => `${m.list.length} class${m.list.length === 1 ? '' : 'es'} adjusted${m.waiting ? ` · <span style="color:#c2410c">${m.waiting} still need${m.waiting === 1 ? 's' : ''} a teacher</span>` : m.list.length ? ' · <span style="color:#047857">nothing waiting</span>' : ''}`;
  function dayWarn(b, ro) {
    const t = S.ctx.today();
    if (b.isoDate === t) return '';
    return `<div class="ab-warn"><span>${b.isoDate > t ? 'You are working on a coming day, not today.' : `${esc(longDate(b.isoDate))} has passed, so it can only be looked at. Today is ${esc(longDate(t))}.`}</span>${S.ctx.readOnly || b.isoDate > t ? '' : btn('adddays', 'Add today or later days', 'go')}</div>`;
  }
  const dayButtons = ro => `${btn('print', 'Print list')}${ro ? '' : btn('postpone', 'Postpone classes') + btn('perm', 'Permanent adjustment') + btn('reset', 'Reset this day', 'red')}`;
  const pill = t => t.need ? `<span class="ab-p wait">${t.done} of ${t.total} given</span>` : t.total ? `<span class="ab-p ok">All ${t.total} given</span>` : '<span class="ab-p mute">No class to give</span>';
  const classHtml = (c, s) => `<span class="cls">${esc(c)}</span> · <span class="sub">${esc(s)}</span>`;
  const causeHtml = k => `<span class="c-${esc(k)}">${esc(causeName(k))}</span>`;
  const shortPeriods = l => l.map(p => p.replace(/\/.*/, '')).filter((p, i, a) => a.indexOf(p) === i).join(', ');
  const dutyOf = (m, a) => (/^duty_/.test(a.cause || '') ? m.duties.find(d => low(d.shortname) === low(a.shortname) && d.text) : null);
  function dutiesHtml(m, phone) {
    if (!m.duties.length) return '';
    const rows = m.duties.map(d => {
      const when = `${esc(shortPeriods(d.periods))}${d.time ? ` · ${esc(d.time)}` : ''}`, open = `data-act="pick" data-sn="${esc(d.shortname)}"`;
      return phone ? `<button type="button" class="ab-dt ph" ${open}><span class="ab-1">${nameHtml(d.shortname)}<span class="c-${esc(d.cause)}" style="flex:none">${d.cause === 'duty_campus' ? 'In campus' : 'Outside'}</span></span><span class="tx">${esc(d.text) || 'No details written'}</span><span class="wh">${when}</span></button>`
        : `<button type="button" class="ab-dt" ${open} title="${esc(d.text)}"><span class="ab-1 nm">${nameHtml(d.shortname)}</span><span class="c-${esc(d.cause)} ty">${d.cause === 'duty_campus' ? 'In campus' : 'Outside campus'}</span><span class="tx">${esc(d.text) || 'No details written'}</span><span class="wh">${when}</span></button>`;
    }).join('');
    return `<div class="ab-all"><p class="ab-st">Duties of this day (${m.duties.length})</p>${rows}</div>`;
  }
  const permTag = '<span class="ab-p perm" title="Given to this teacher every week until it is stopped">Permanent</span>';
  function permHtml(b, ro, phone) {
    const l = b.permanent || []; if (!l.length) return '';
    const per = p => b.periods.indexOf(p);
    return `<div class="ab-all"><div class="ab-row" style="justify-content:space-between;margin-bottom:6px"><p class="ab-st" style="margin:0">Permanent adjustments (${l.length})</p></div><p style="font-size:11.5px;font-weight:700;color:#475569;margin:0 0 6px">Every week until stopped. They come into each day by themselves when the day is made ready.</p>${l.slice().sort((x, y) => x.dow - y.dow || per(x.period) - per(y.period)).map(x => `<div class="ab-pm${phone ? ' ph' : ''}"><span class="per">${DAYS[x.dow].slice(0, 3)} ${esc(x.period.replace(/\/.*/, ''))}</span><span class="g">${classHtml(x.cls, x.subject)}</span><span class="w"><span class="ab-cd aw">${esc(x.from)}</span> ${esc(name(x.from))} <b class="ab-ar">→</b> <span class="ab-cd to">${esc(x.to)}</span> <b style="font-weight:600">${esc(name(x.to))}</b></span><small>since ${shortDate(x.since)}</small>${ro ? '' : btn('permstop', 'Stop', 'red', { id: x.id })}</div>`).join('')}</div>`;
  }
  const pill1 = t => t.total ? `<span class="ab-p ${t.need ? 'wait' : 'ok'}" title="${t.done} of ${t.total} classes given">${t.need ? `${t.need} to give` : '✓ Done'}</span>` : '<span class="ab-p mute">No class</span>';
  const awayCard = (t, on) => `<button type="button" class="ab-t ${on ? 'on' : ''}" data-act="pick" data-sn="${esc(t.shortname)}" title="${who(t.shortname)}"><span class="ab-1">${nameHtml(t.shortname)}</span><span class="ab-2">${t.reasons.map(r => `<span class="ab-rs c-${esc(r.cause)}">${esc(causeName(r.cause))}</span>`).join('') || '<span class="ab-rs">No reason yet</span>'}${pill1(t)}</span></button>`;
  function addSelect(b, m) {
    const known = S.ctx.teachers(), has = new Set(m.away.map(t => low(t.shortname)));
    const opts = b.rows.filter(r => b.periods.some(p => r.periods[p]) && !has.has(low(r.shortname)) && (!known.size || known.has(low(r.shortname))))
      .map(r => [r.shortname, name(r.shortname) || r.shortname]).sort((x, y) => x[1].localeCompare(y[1]));
    return `<select id="abAdd" aria-label="Choose a teacher who is away"><option value="">+ Choose a teacher who is away</option>${opts.map(([sn, n]) => `<option value="${esc(sn)}" ${low(sn) === low(S.pick) ? 'selected' : ''}>${esc(n)}${n === sn ? '' : ` (${esc(sn)})`}</option>`).join('')}</select>`;
  }
  const time = p => S.ctx.timeOf(p, S.board.isoDate);
  const lessonText = l => l && l.topic ? `<small title="${esc(l.topic)}">${l.taught ? '<span style="color:#047857">✓ Taught</span> ' : ''}${esc(l.topic)}</small>` : '';

  // One class of the chosen teacher: what it is, what has happened to it, and what can be done.
  function classParts(t, l, ro) {
    const d = { sn: t.shortname, p: l.period }, busy = S.busy.has(low(t.shortname) + '|' + l.period);
    const cls = l.cls ? classHtml(l.cls, l.subj) : '';
    if (busy) return { css: 'off', cls, note: 'Saving…', act: '' };
    if (l.kind === 'given') return { css: 'given', cls, note: ro ? `<span class="ab-to">✓ ${who(l.to)}</span>` : '', lesson: (l.permanent ? ` ${permTag}` : '') + lessonText(l.lesson), act: ro ? '' : holder(t.shortname, l.period, l.to, false) + btn('remove', 'Remove', 'red', d) };
    if (l.kind === 'again') return { css: 'need', cls, note: ro ? `<span style="color:#c2410c">${who(l.to)} is away too</span>` : '', act: ro ? '' : holder(t.shortname, l.period, l.to, true) + btn('remove', 'Remove', 'red', d) };
    if (l.kind === 'takenAway') return { css: 'need', cls, note: `<span style="color:#c2410c">for ${who(l.from)}</span>`, act: ro ? '' : holder(l.from, l.period, t.shortname, true) };
    if (l.kind === 'need') return { css: 'need', cls, note: ro ? 'Needs a teacher' : '', act: ro ? '' : chooser(t, l.period, l.cls) };
    if (l.kind === 'taken') return { css: 'off', cls, note: `Taking this for ${who(l.from)}`, act: '' };
    if (l.kind === 'notheld') return { css: 'off', cls: cls || esc(l.why), note: cls ? esc(l.why) : 'No teacher needed', act: '' };
    if (l.kind === 'stays') return { css: 'off', cls, note: 'Not away in this period', act: '' };
    return { css: 'off', cls, note: '', act: '' };   // no reason yet
  }
  const reasonLine = t => t.reasons.map(r => `<b>${esc(causeName(r.cause))}</b>${r.cause === 'leave' ? ', whole day' : ': ' + esc(r.periods.join(', '))}${r.time_from || r.time_to ? ` · ${esc(r.time_from || '')}–${esc(r.time_to || '')}` : ''}${r.description ? ` · ${esc(r.description)}` : ''}`).join('<br>');
  const reasonPick = t => `<div class="ab-pills">${CAUSES.map(c => `<button type="button" class="ab-b c-${c[0]}" title="${c[2]}" data-act="cause" data-sn="${esc(t.shortname)}" data-c="${c[0]}">${c[1]}</button>`).join('')}</div>`;
  // The reason as a dropdown with its periods beside it, all on one line.
  const reasonBar = t => { const r = t.reasons[0]; return `<div class="ab-row" style="margin-bottom:10px;flex-wrap:${phone1() && r.cause !== 'leave' ? 'wrap' : 'nowrap'}"><span class="ab-st" style="margin:0"><span class="ab-n s2">${phone1() ? 1 : 2}</span>Why</span><select class="ab-why1 c-${esc(r.cause)}" data-why="${esc(t.shortname)}" aria-label="Reason">${CAUSES.map(c => `<option value="${c[0]}" ${c[0] === r.cause ? 'selected' : ''}>${c[1]}</option>`).join('')}</select>${r.cause === 'leave' ? '<span style="font-size:13px;font-weight:700;color:#475569">whole day</span>' : `<span style="font-size:13px;font-weight:700;color:#475569;flex:1;min-width:120px;overflow-wrap:anywhere">${esc(r.periods.join(', '))}${r.time_from || r.time_to ? ` · ${esc(r.time_from || '')}–${esc(r.time_to || '')}` : ''}${r.description ? ` · ${esc(r.description)}` : ''}</span>${btn('reason', 'Edit', '', { sn: t.shortname })}`}</div>`; };
  const phone1 = () => S.ctx.phone();
  const step = (n, txt, k) => `<p class="ab-st"><span class="ab-n s${k || n}">${n}</span>${txt}</p>`;

  function teacherHtml(t, ro, phone) {
    const clear = ro || !(t.reasons.length || t.need || t.lines.some(l => l.kind === 'given' && !l.permanent)) ? '' : btn('notaway', 'Not away', 'red', { sn: t.shortname });
    const own = t.lines.filter(l => l.kind === 'stays');
    const stays = own.length ? `<p class="ab-own">Still takes ${own.length === 1 ? 'this class' : 'these classes'}: ${own.map(l => `<span><b>${esc(l.period.replace(/\/.*/, ''))}</b> ${esc(l.cls)} ${esc(l.subj)}</span>`).join('')}</p>` : '';
    const lines = t.lines.filter(l => l.kind !== 'stays').map(l => {
      const x = classParts(t, l, ro);
      const tm = time(l.period), one = `${x.cls}${x.note ? `<small>${x.note}</small>` : ''}${x.lesson || ''}`, to = x.act && ['given', 'need'].includes(x.css) ? '<span class="ab-ar" aria-hidden="true">→</span>' : '';
      return phone ? `<div class="ab-m ${x.css}"><div class="ab-1"><span class="per" style="flex:none;font-size:12px;font-weight:900">${esc(l.period.replace(/\/.*/, ''))}</span><span class="g" style="font-size:12.5px;font-weight:800">${x.cls}</span>${tm ? `<span style="flex:none;font-size:11px;font-weight:700;color:#64748b">${esc(tm)}</span>` : ''}</div>${x.note ? `<div style="font-size:12.5px;font-weight:700">${x.note}</div>` : ''}${x.act ? `<div class="ab-1" style="margin-top:6px">${x.act}</div>` : ''}</div>`
        : `<div class="ab-c ${x.css}"><div class="p per" title="${esc(l.period)} ${esc(tm)}">${esc(l.period.replace(/\/.*/, ''))} <small>${esc(tm)}</small></div><div class="k">${one}</div>${x.act ? `${to}<div class="a">${x.act}</div>` : ''}</div>`;
    }).join('') || `<div class="ab-none">${own.length ? 'No class falls in the time away.' : 'No class on this day.'}</div>`;
    const why = t.reasons.length
      ? !ro ? reasonBar(t) : `${step(phone ? 1 : 2, 'Why', 2)}<div class="ab-row" style="justify-content:space-between;margin-bottom:16px"><span style="font-size:13.5px;font-weight:700;flex:1;min-width:0;overflow-wrap:anywhere">${reasonLine(t)}</span>${ro ? '' : btn('reason', 'Change reason', '', { sn: t.shortname })}</div>`
      : ro ? '' : `${step(phone ? 1 : 2, 'Why is this teacher away?', 2)}<div style="margin-bottom:16px">${reasonPick(t)}</div>`;
    const wait = ro ? [] : waitingOf(t), n = Object.values(choices(t)).filter(Boolean).length, o = S.opts[low(t.shortname)];
    const bulk = wait.length ? `<div class="ab-bulk"><span>Free teachers are suggested. Tap a name to change it.</span><button type="button" class="ab-b go" data-act="giveall" ${n && !(o && o.loading) ? '' : 'disabled'}>${n ? `Give ${n === 1 ? 'this class' : `these ${n} classes`}` : 'Give the classes'}</button></div>` : '';
    return `<div class="ab-row" style="justify-content:space-between;margin-bottom:12px"><div style="flex:1;min-width:0;overflow-wrap:anywhere" class="ab-tt"><span class="ab-cd">${esc(t.shortname)}</span><b>${esc(name(t.shortname) || t.shortname)}</b> ${t.reasons.length || t.total ? pill(t) : ''}</div>${ro || !t.reasons.length ? '' : btn('moredays', 'Other days too', '', { sn: t.shortname })}${clear}</div>
      ${why}${step(phone ? 2 : 3, t.reasons.length || t.done ? 'Who takes each class?' : 'Classes on this day', 3)}${t.reasons.length || t.done || ro ? '' : '<p style="font-size:12.5px;font-weight:700;color:#64748b;margin:0 0 8px">Choose the reason first. Then you can give these classes away.</p>'}${phone ? '' : bulk}${lines}${stays}${phone && bulk ? `<div style="position:sticky;bottom:0;background:#fff;padding:10px 0 4px;border-top:1.5px solid #e2e8f0">${bulk}</div>` : ''}`;
  }

  function deskHtml(b, m, ro) {
    const t = S.pick ? m.teacher(S.pick) : null;
    const rows = m.list.map(a => `<tr style="${a.again ? 'background:#fff7ed' : ''}" title="${esc((dutyOf(m, a) || {}).text || '')}"><td><b class="per">${esc(a.period.replace(/\/.*/, ''))}</b></td><td>${classHtml(a.cls, a.subj)}${a.lesson && a.lesson.taught ? ' <span class="ab-p ok">Taught</span>' : ''}</td><td>${a.permanent ? `${permTag} ` : ''}<span class="ab-cd aw">${esc(a.shortname)}</span> <b class="nm">${esc(name(a.shortname))}</b>${a.cause ? ` · ${causeHtml(a.cause)}${dutyOf(m, a) ? `<span style="color:#475569">: ${esc(dutyOf(m, a).text)}</span>` : ''}` : ''}</td><td class="ab-to" style="width:290px">${ro || S.busy.has(low(a.shortname) + '|' + a.period) ? who(a.coveredBy) : holder(a.shortname, a.period, a.coveredBy, a.again)}</td>${ro ? '' : `<td style="white-space:nowrap;text-align:right">${S.busy.has(low(a.shortname) + '|' + a.period) ? 'Saving…' : `${a.lesson && a.lesson.schedule_id && !a.lesson.taught ? btn('hold', 'Hold lesson', '', { sn: a.shortname, p: a.period }) + ' ' : ''}${btn('remove', 'Remove', 'red', { sn: a.shortname, p: a.period })}`}</td>`}</tr>`).join('');
    return `${dayStrip(b)}<div class="ab-head"><div><h3>Adjustments for ${esc(longDate(b.isoDate))}</h3><div class="ab-sum">${sumText(m)}</div></div><div class="ab-row">${dayButtons(ro)}</div></div>${dayWarn(b, ro)}
      <div class="ab-cols"><div>${step(1, 'Who is away?')}${m.away.map(x => awayCard(x, low(x.shortname) === low(S.pick))).join('')}${ro ? (m.away.length ? '' : '<div class="ab-none">Nobody is away.</div>') : addSelect(b, m)}</div>
      <div class="ab-who">${t ? teacherHtml(t, ro, false) : `<div class="ab-none" style="border:0;padding:44px 16px">${ro ? 'Choose a teacher on the left to see the classes.' : 'Choose the teacher who is away on the left.<br>Then pick the reason and give each class to a free teacher.'}</div>`}</div></div>
      <div class="ab-all"><p class="ab-st">All adjustments of this day (${m.list.length})</p>${m.list.length ? `<div style="overflow-x:auto"><table class="ab-tb"><thead><tr><th>Period</th><th>Class</th><th class="aw">Teacher away</th><th class="to">Class goes to</th>${ro ? '' : '<th></th>'}</tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="ab-none">No class is adjusted yet.</div>'}</div>${dutiesHtml(m, false)}${permHtml(b, S.ctx.readOnly, false)}`;
  }

  // The phone: one thing at a time. A teacher opens as a page of its own with a Back button.
  function phoneHtml(b, m, ro) {
    if (S.pick) return `${btn('back', '‹ Back to all teachers')}<div style="height:8px"></div>${dayStrip(b, true)}${teacherHtml(m.teacher(S.pick), ro, true)}`;
    const tabs = `<div class="ab-tabs"><button type="button" class="${S.tab === 'away' ? 'on' : ''}" data-act="tab" data-t="away">Who is away (${m.away.length})</button><button type="button" class="${S.tab === 'list' ? 'on' : ''}" data-act="tab" data-t="list">Adjusted (${m.list.length})</button></div>`;
    const list = m.list.map(a => `<div class="ab-m ${a.again ? 'need' : 'given'}"><div class="ab-1"><span class="per" style="flex:none;font-size:12px;font-weight:900">${esc(a.period.replace(/\/.*/, ''))}</span><span class="g" style="font-size:12.5px;font-weight:800">${classHtml(a.cls, a.subj)}</span>${a.lesson && a.lesson.taught ? '<span class="ab-p ok" style="flex:none">Taught</span>' : ''}</div><div class="ab-1" style="font-size:12px;font-weight:700;color:#475569"><span class="g">${a.permanent ? 'For' : 'Away'}: ${who(a.shortname)}${a.cause ? ` · ${causeHtml(a.cause)}` : ''}</span>${a.permanent ? permTag : ''}</div><div class="ab-1" style="margin-top:6px">${ro ? `<span class="ab-to">✓ ${who(a.coveredBy)}</span>` : S.busy.has(low(a.shortname) + '|' + a.period) ? 'Saving…' : holder(a.shortname, a.period, a.coveredBy, a.again) + btn('remove', 'Remove', 'red', { sn: a.shortname, p: a.period })}</div>${!ro && a.lesson && a.lesson.schedule_id && !a.lesson.taught ? `<div class="ab-1" style="margin-top:6px">${btn('hold', 'Hold lesson', '', { sn: a.shortname, p: a.period })}</div>` : ''}</div>`).join('');
    return `${dayStrip(b)}<h3 style="font-size:15px;font-weight:900;margin:0">${esc(longDate(b.isoDate))}</h3><div class="ab-sum">${sumText(m)}</div>${dayWarn(b, ro)}${tabs}
      ${S.tab === 'away' ? `${ro ? '' : `<div style="margin-bottom:10px">${addSelect(b, m)}</div>`}${m.away.map(t => awayCard(t, false)).join('') || '<div class="ab-none">Nobody is away yet.</div>'}` : (list || '<div class="ab-none">No class is adjusted yet.</div>') + dutiesHtml(m, true) + permHtml(b, S.ctx.readOnly, true)}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px;border-top:1.5px solid #e2e8f0;padding-top:14px">${dayButtons(ro)}</div>`;
  }

  // ── actions ──
  function click(e) {
    const x = e.target.closest('[data-act]'); if (!x) return;
    const a = x.dataset.act, d = x.dataset, c = S.ctx;
    if (a === 'pick') { S.pick = d.sn; paint(true); if (c.phone()) S.el.scrollIntoView({ block: 'start' }); }
    else if (a === 'back') { S.pick = null; paint(true); }
    else if (a === 'tab') { S.tab = d.t; paint(true); }
    else if (a === 'setup') c.openSetup();
    else if (a === 'postpone') c.openPostpone();
    else if (a === 'print') c.print();
    else if (a === 'adddays') daysBox();
    else if (a === 'day') openDay(d.d);
    else if (!ready()) return;
    else if (a === 'cause') { if (d.c === 'leave') saveReason(d.sn, { cause: 'leave', periods: [] }, x); else reasonBox(d.sn, d.c); }
    else if (a === 'reason') reasonBox(d.sn);
    else if (a === 'choose') drop(x, d.sn, d.p, '');
    else if (a === 'swap') drop(x, d.sn, d.p, d.old);
    else if (a === 'giveall') giveAll();
    else if (a === 'remove') removeBox(d.sn, d.p);
    else if (a === 'notaway') notAwayBox(d.sn);
    else if (a === 'reset') resetBox();
    else if (a === 'perm') permBox();
    else if (a === 'permstop') permStopBox(d.id);
    else if (a === 'moredays') daysBox(d.sn);
    else if (a === 'hold') {
      const adj = S.board.adjustments.find(y => low(y.shortname) === low(d.sn) && y.period === d.p); if (!adj || !adj.lesson) return;
      x.disabled = true;
      c.hold(adj.lesson, S.board.isoDate, d.p).then(() => { c.toast('Held. The lesson moves to the next class.', 'success'); c.reload(); }).catch(er => { x.disabled = false; c.toast(er.message, 'error'); });
    }
  }

  // Back on a phone steps out of what was opened last: the names, a question, a teacher's page, the Adjusted tab.
  const enter = back => (S.ctx.enter ? S.ctx.enter(back) : () => {});
  function steps() {
    const me = S; me.step = me.step || {};
    [['tab', me.tab === 'list', () => { me.tab = 'away'; }], ['pick', !!me.pick, () => { me.pick = null; }]].forEach(([k, on, undo]) => {
      if (on && !me.step[k]) me.step[k] = enter(() => { me.step[k] = null; undo(); if (S === me) paint(true); });
      else if (!on && me.step[k]) { me.step[k](); me.step[k] = null; }
    });
  }

  function box(title, sub, body, foot) {
    document.querySelectorAll('.abm').forEach(o => o.close());
    const o = document.createElement('div'); o.className = 'abm'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
    o.innerHTML = `<div><div class="h"><h4>${title}</h4>${sub ? `<p>${sub}</p>` : ''}</div><div class="c">${body}<div class="e" role="alert"></div></div><div class="f">${foot}</div></div>`;
    o.close = () => { o.remove(); leave(); document.removeEventListener('keydown', o.esc); };
    const leave = enter(() => o.close());
    o.esc = e => { if (e.key === 'Escape') o.close(); };
    o.fail = t => { o.querySelector('.e').textContent = t; o.querySelectorAll('.f button').forEach(b => { b.disabled = false; }); };
    document.addEventListener('keydown', o.esc);
    o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-x="no"]')) o.close(); });
    document.body.appendChild(o);
    return o;
  }
  const no = t => `<button type="button" class="ab-b" data-x="no">${t}</button>`;
  // Ask, do it, close, refresh. The answer of the server is shown in the box when it refuses.
  function run(o, b, fn, args, okText) {
    o.querySelectorAll('.f button').forEach(y => { y.disabled = true; }); o.querySelector('.e').textContent = '';
    const was = b.textContent; b.textContent = 'Please wait…';
    S.ctx.call(fn, args).then(r => {
      if (!r || !r.success) { b.textContent = was; o.fail((r && r.message) || 'It did not work. Please try again.'); S.ctx.reload(); return; }
      o.close(); S.ctx.toast(okText(r), 'success'); S.ctx.reload();
    }).catch(() => { b.textContent = was; o.fail('No connection. Please try again.'); });
  }

  // Tick any coming working days. Without a teacher: they are made ready. With a teacher: the same reason is saved for those days too.
  function daysBox(sn) {
    const c = S.ctx, me = S, t = sn ? model(S.board).teacher(sn) : null, why = t && t.reasons[0], here = ready() ? S.board.isoDate : '', has = new Set((ready() && S.board.days) || []);
    const o = box(t ? `${who(t.shortname)}: other days too` : 'Get days ready', t ? `${esc(causeName(why.cause))}${why.cause === 'leave' ? ', whole day' : ': ' + esc(why.periods.join(', '))}. Tick every day it is the same. A reason already set on those days is replaced.` : 'Tick the days you want to work on. Holidays are left out. Everything stays saved and can be changed until the day has passed.',
      `<div data-l class="ab-dl"><div class="ab-none">Checking the calendar…</div></div><label>Any later day<input type="date" data-date min="${c.plus(1)}"></label>`,
      (t ? '' : '<button type="button" class="ab-b" data-mk>Make-up day on a holiday</button>') + no('Cancel') + `<button type="button" class="ab-b go" data-go>${t ? 'Save for these days' : 'Get ready'}</button>`);
    const mk = o.querySelector('[data-mk]'); if (mk) mk.onclick = () => { o.close(); c.openSetup(); };
    const listEl = o.querySelector('[data-l]'), on = new Set(); let days = [];
    const draw = () => {
      listEl.innerHTML = days.filter(d => d.date !== (t ? here : '') && (!d.off || d.extra)).map(d => {
        const done = !t && has.has(d.date);
        return `<label class="tk ${done ? 'done' : ''}"><input type="checkbox" value="${d.date}" ${on.has(d.date) ? 'checked' : ''} ${done || d.off ? 'disabled' : ''}><span>${shortDate(d.date)}${d.date === c.today() ? ' · today' : ''}${done ? ' · ready' : d.off ? ` · ${esc(d.off)}` : ''}</span></label>`;
      }).join('') || '<div class="ab-none">No working day in the next three weeks.</div>';
    };
    c.workingDays(c.today(), c.plus(21)).then(l => { if (!l) { listEl.innerHTML = '<div class="ab-none">Could not read the calendar. Close this and try again.</div>'; return; } days = [...l, ...days.filter(d => !l.some(x => x.date === d.date))]; draw(); });
    o.addEventListener('change', e => {
      const x = e.target;
      if (x.type === 'checkbox') { if (x.checked) on.add(x.value); else on.delete(x.value); return; }
      if (!x.hasAttribute('data-date') || !/^\d{4}-\d{2}-\d{2}$/.test(x.value) || x.value < c.today()) return;
      const iso = x.value;
      c.workingDays(iso, iso).then(l => {
        if (!l || !l[0]) { o.fail('Could not check that day. Try again.'); return; }
        o.querySelector('.e').textContent = l[0].off ? `${longDate(iso)} is not a working day (${l[0].off}).` : '';
        if (l[0].off) return;
        if (!days.some(d => d.date === iso)) { days.push({ ...l[0], extra: true }); days.sort((a, b) => a.date.localeCompare(b.date)); }
        if (!(has.has(iso) && !t) && iso !== (t ? here : '')) on.add(iso);
        x.value = ''; draw();
      });
    });
    o.querySelector('[data-go]').onclick = e => {
      const pick = [...on].sort(), b = e.target; if (!pick.length) return o.fail('Tick at least one day.');
      o.querySelectorAll('.f button').forEach(y => { y.disabled = true; }); o.querySelector('.e').textContent = '';
      const bad = [], ok = [], note = [];
      pick.reduce((q, iso) => q.then(() => {
        b.textContent = `${shortDate(iso)}…`;
        return (has.has(iso) ? Promise.resolve({ success: true }) : c.ready(iso)).then(r => (!r || !r.success || !t ? r
          : c.saveReason({ shortname: t.shortname, date: iso, cause: why.cause, periods: why.periods, from_period: why.periods[0], duty_type: why.duty_type || why.description, duty_place: why.duty_place, time_from: why.time_from, time_to: why.time_to })))
          .then(r => { if (r && r.success) ok.push(iso); if (r && r.skipped && r.skipped.length) note.push(`${shortDate(iso)}, permanent: ${r.skipped.join(', ')}`); if (!r || !r.success) bad.push(`${shortDate(iso)}: ${(r && r.message) || 'not saved'}`); }, () => bad.push(`${shortDate(iso)}: no connection`));
      }), Promise.resolve()).then(() => {
        b.textContent = t ? 'Save for these days' : 'Get ready';
        if (ok.length) {
          const txt = `${ok.map(shortDate).join(', ')}: ${t ? 'saved. Open each day to give the classes' : 'ready'}.`;
          c.toast([txt, ...bad, ...note].join(' · '), bad.length || note.length ? 'error' : 'success');
          o.close(); if (S === me) openDay(ok[0]);
        } else { o.fail(bad.join(' · ')); c.reload(); }
      });
    };
  }

  // Permanent adjustment: from whom, which classes of the week, to whom. Only teachers who are free in every ticked period are offered.
  function permBox() {
    const c = S.ctx, me = S, o = box('Permanent adjustment', 'These classes go to the other teacher every week, until you stop it.', '<div data-b><div class="ab-none">Loading the routine…</div></div>', no('Cancel') + '<button type="button" class="ab-b go" data-go disabled>Save</button>');
    const el = o.querySelector('[data-b]'), go = o.querySelector('[data-go]'), on = new Set(); let f = null, from = '', to = '';
    const taken = () => S.board.permanent || [], per = p => S.board.periods.indexOf(p), has = (s, sn) => s.sn.some(n => low(n) === low(sn));
    const opts = (l, sel, first) => `<option value="">${first}</option>${l.map(sn => [sn, name(sn) || sn]).sort((x, y) => x[1].localeCompare(y[1])).map(([sn, n]) => `<option value="${esc(sn)}" ${low(sn) === low(sel) ? 'selected' : ''}>${esc(n)}${n === sn ? '' : ` (${esc(sn)})`}</option>`).join('')}`;
    const classes = () => { const m = new Map(); f.slots.filter(s => has(s, from)).forEach(s => { const k = s.dow + '|' + s.period; if (!m.has(k)) m.set(k, { k, dow: s.dow, period: s.period, l: [] }); m.get(k).l.push(s); }); return [...m.values()].sort((x, y) => x.dow - y.dow || per(x.period) - per(y.period)); };
    const free = () => f.teachers.filter(t => low(t) !== low(from) && [...on].every(k => { const [d, p] = [Number(k.split('|')[0]), k.slice(k.indexOf('|') + 1)]; return !f.slots.some(s => s.dow === d && s.period === p && has(s, t)) && !taken().some(x => x.dow === d && x.period === p && low(x.to) === low(t)) && (!f.honours || f.slots.filter(s => s.dow === d && s.period === p && has(s, from)).every(s => f.honours.includes(low(t)) === (s.sec === 'honours'))); }));
    function draw() {
      const l = from ? classes() : [], can = on.size ? free() : []; if (to && !can.some(t => low(t) === low(to))) to = '';
      const top = (el.querySelector('.ab-dl') || {}).scrollTop || 0;
      el.innerHTML = `<label style="margin-top:0">1. Whose classes?<select data-from>${opts(f.teachers.filter(t => f.slots.some(s => has(s, t))), from, 'Choose a teacher')}</select></label>
        ${from ? `<label>2. Which classes? (${on.size} ticked)</label><div class="ab-dl pm">${l.map(x => { const old = taken().find(y => y.dow === x.dow && y.period === x.period && low(y.from) === low(from)); return `<label class="tk ${old ? 'done' : ''}"><input type="checkbox" value="${esc(x.k)}" ${on.has(x.k) ? 'checked' : ''} ${old ? 'disabled' : ''}><span><b class="per">${DAYS[x.dow].slice(0, 3)} ${esc(x.period.replace(/\/.*/, ''))}</b> ${esc([...new Set(x.l.map(s => s.cls))].join(' + '))} <small>${old ? 'goes to ' + esc(old.to) : esc(x.l[0].subject)}</small></span></label>`; }).join('')}</div>` : ''}
        ${on.size ? `<label>3. Who takes them?${can.length ? `<select data-to>${opts(can, to, `Choose from ${can.length} free teacher${can.length === 1 ? '' : 's'}`)}</select>` : ''}</label>${can.length ? '' : '<p class="e" style="margin:0">No teacher is free in all of these periods. Tick fewer classes and add the others separately.</p>'}` : ''}`;
      const dl = el.querySelector('.ab-dl'); if (dl) dl.scrollTop = top;
      go.disabled = !(from && on.size && to);
    }
    c.call('getPermanentAdjust', []).then(r => { if (!r || !r.success) { el.innerHTML = `<div class="ab-none">${esc((r && r.message) || 'Could not read the routine.')}</div>`; return; } f = r; from = S.pick && f.slots.some(s => has(s, S.pick)) ? S.pick : ''; draw(); })
      .catch(() => { el.innerHTML = '<div class="ab-none">No connection. Close this and try again.</div>'; });
    el.addEventListener('change', e => {
      const x = e.target;
      if (x.hasAttribute('data-from')) { from = x.value; to = ''; on.clear(); } else if (x.hasAttribute('data-to')) to = x.value; else if (x.checked) on.add(x.value); else on.delete(x.value);
      draw();
    });
    go.onclick = () => run(o, go, 'setPermanentAdjust', [from, to, [...on].map(k => ({ dow: Number(k.split('|')[0]), period: k.slice(k.indexOf('|') + 1) }))], r => `${r.added} class${r.added === 1 ? '' : 'es'} a week now go${r.added === 1 ? 'es' : ''} to ${to}.${r.skipped.length ? ` Not placed: ${r.skipped.join(' · ')}` : ''}`);
  }
  function permStopBox(id) {
    const x = (S.board.permanent || []).find(y => String(y.id) === String(id)); if (!x) return;
    const opt = (v, t, s) => `<label class="tk" style="align-items:flex-start;padding:11px"><input type="radio" name="abPerm" value="${v}" ${v === 'stop' ? 'checked' : ''} style="margin-top:2px"><span><b style="font-size:14px;font-weight:900;color:#0f172a">${t}</b><br>${s}</span></label>`;
    const o = box('Stop this permanent adjustment?', `${DAYS[x.dow]} ${esc(x.period)} · ${esc(x.cls)} · ${esc(x.subject)}<br>${who(x.from)} → ${who(x.to)}`,
      opt('stop', 'Stop from tomorrow', 'Today stays as it is. It is taken off the coming days.') + opt('delete', 'Delete it, today too', 'It is taken off today and the coming days.') + '<p style="font-size:12.5px;font-weight:700;color:#475569;margin:8px 0 0">The class goes back to its own teacher, and both get a notice. Days that have passed keep their record.</p>',
      no('Keep it') + '<button type="button" class="ab-b stop" data-go>Stop</button>');
    const go = o.querySelector('[data-go]'), mode = () => o.querySelector('[name=abPerm]:checked').value;
    o.addEventListener('change', () => { go.textContent = mode() === 'delete' ? 'Delete' : 'Stop'; });
    go.onclick = () => run(o, go, 'stopPermanentAdjust', [x.id, mode()], () => 'Permanent adjustment stopped');
  }

  function removeBox(sn, p) {
    const a = S.board.adjustments.find(y => low(y.shortname) === low(sn) && y.period === p); if (!a) return;
    const o = box('Remove this adjustment?', `${esc(p)} · ${esc(a.originalClass.replace(';', ' · '))}`,
      `<p style="font-size:14px;font-weight:700;margin:0">${who(a.coveredBy)} will no longer take this class. It goes back to ${who(a.shortname)}. The teachers get a notice.</p>${a.permanent ? '<p style="font-size:13px;font-weight:700;color:#4338ca;margin:8px 0 0">This is a permanent adjustment. It is removed only from this day. To end it, press Stop in the permanent list.</p>' : ''}${a.lesson && a.lesson.taught ? '<p class="e">This class is already marked as taught. Removing it also takes away the XP for it.</p>' : ''}`,
      no('Keep it') + '<button type="button" class="ab-b stop" data-go>Remove</button>');
    o.querySelector('[data-go]').onclick = e => run(o, e.target, 'removeClassAdjustment', [S.board.isoDate, a.shortname, p], () => 'Adjustment removed');
  }
  function notAwayBox(sn) {
    const t = model(S.board).teacher(sn), n = S.board.adjustments.filter(a => !a.permanent && low(a.shortname) === low(sn)).length;
    const o = box(`${who(t.shortname)} is not away?`, '', `<p style="font-size:14px;font-weight:700;margin:0">${n ? `The reason and ${n === 1 ? 'the 1 adjustment' : `all ${n} adjustments`} of this teacher are removed. The classes go back to their own teacher, and the teachers get a notice.` : 'The reason is removed. No class was given away yet.'}</p>`,
      no('Cancel') + '<button type="button" class="ab-b stop" data-go>Yes, not away</button>');
    o.querySelector('[data-go]').onclick = e => run(o, e.target, 'clearTeacherAdjustments', [S.board.isoDate, t.shortname], () => { S.pick = null; return `${t.shortname} is not away any more`; });
  }
  function resetBox() {
    const n = S.board.adjustments.filter(a => !a.permanent).length, k = new Set(S.board.absences.filter(a => a.source !== 'exam').map(a => low(a.shortname))).size, day = longDate(S.board.isoDate);
    const exam = S.board.absences.some(a => a.source === 'exam');
    const opt = (v, t, s) => `<label class="tk" style="align-items:flex-start;padding:11px"><input type="radio" name="abReset" value="${v}" ${v === 'clear' ? 'checked' : ''} style="margin-top:2px"><span><b style="font-size:14px;font-weight:900;color:#0f172a">${t}</b><br>${s}</span></label>`;
    const o = box(`Reset ${esc(day)}`, 'This cannot be undone. Every teacher concerned gets a notice.',
      opt('clear', 'Start this day again', `Removes ${n} adjustment${n === 1 ? '' : 's'} and the reasons of ${k} teacher${k === 1 ? '' : 's'}. The day stays ready.${exam ? ' Exam duties stay.' : ''}`)
      + opt('delete', 'Delete this day', 'For a day opened by mistake. Everything of this day goes, and the board shows the day before it.')
      + '<p style="font-size:12.5px;font-weight:700;color:#475569;margin:8px 0 0">Postponed classes and the permanent list are not changed.</p>',
      no('Cancel') + '<button type="button" class="ab-b stop" data-go>Start again</button>');
    const go = o.querySelector('[data-go]'), mode = () => o.querySelector('[name=abReset]:checked').value;
    o.addEventListener('change', () => { go.textContent = mode() === 'delete' ? 'Delete this day' : 'Start again'; });
    go.onclick = () => { const del = mode() === 'delete'; run(o, go, 'resetAdjustmentDay', [S.board.isoDate, mode()], () => { S.pick = null; return del ? `${day} deleted` : `${day} is clear. You can start again.`; }); };
  }

  // earlier duty types or places for this kind of duty; the one in use now is always in the list
  function dutyList(all, cause, kind, now) {
    const l = (all || []).filter(x => x.cause === cause && x.kind === kind).map(x => x.label);
    if (now && !l.some(x => low(x) === low(now))) l.unshift(now);
    return l;
  }
  function saveReason(sn, data, b, o) {
    const was = b && b.innerHTML; if (b) { b.disabled = true; if (o) b.textContent = 'Saving…'; }
    const back = t => { if (b) { b.disabled = false; b.innerHTML = was; } if (o) o.fail(t); else S.ctx.toast(t, 'error'); };
    S.ctx.saveReason({ shortname: sn, date: S.board.isoDate, ...data }).then(r => {
      if (!r || !r.success) return back((r && r.message) || 'Could not save.');
      if (o) o.close();
      S.pick = sn;
      S.ctx.toast(r.covering && r.covering.length ? `Saved. ${sn} was also taking ${r.covering.join(', ')}: choose another teacher there.` : 'Reason saved. Check the suggested teachers below, then give the classes.', 'success');
      S.ctx.reload();
    }).catch(() => back('No connection. Please try again.'));
  }
  function reasonBox(sn, cause) {
    const t = model(S.board).teacher(sn), cur = t.reasons[0] || null; let k = cause || (cur && cur.cause) || '';
    const o = box(`Why is ${who(t.shortname)} away?`, '', '<div data-b></div>', no('Cancel') + '<button type="button" class="ab-b go" data-go>Save</button>');
    const same = () => cur && cur.cause === k;
    const label = p => { const l = t.lines.find(x => x.period === p); return `<b>${esc(p)}</b> <span style="color:#64748b">${l && l.cls ? esc(l.cls) : 'no class'}</span>`; };
    const ticks = () => S.board.periods.map(p => `<label class="tk"><input type="checkbox" class="abPer" value="${esc(p)}" ${same() && cur.periods.includes(p) ? 'checked' : ''}><span>${label(p)}</span></label>`).join('');
    function draw() {
      const duty = k === 'duty_campus' || k === 'duty_outside', def = CAUSES.find(c => c[0] === k);
      const first = (t.lines[0] || {}).period;
      o.querySelector('[data-b]').innerHTML = `<div class="ab-why">${CAUSES.map(c => `<button type="button" class="ab-o ${c[0] === k ? 'on' : ''}" data-k="${c[0]}" aria-pressed="${c[0] === k}"><b>${c[1]}</b><span>${c[2]}</span></button>`).join('')}</div>
        ${def ? `<p style="font-size:12.5px;font-weight:700;color:#475569;margin:10px 0 0">${def[3]}</p>` : ''}
        ${k === 'early_leave' ? `<label>Leaves from<select id="abFrom">${S.board.periods.map(p => { const l = t.lines.find(x => x.period === p); return `<option value="${esc(p)}" ${(same() ? cur.periods[0] : first) === p ? 'selected' : ''}>${esc(p)}${l && l.cls ? ' · ' + esc(l.cls) : ' · no class'}</option>`; }).join('')}</select></label>` : ''}
        ${duty ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 10px"><div data-f="type"></div><div data-f="place"></div></div>' : ''}
        ${duty || k === 'short_leave' ? `<label>Tick the periods away</label>${ticks()}` : ''}
        ${duty ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><label>From (optional)<input id="abTf" type="time" value="${esc(same() ? cur.time_from : '')}"></label><label>To (optional)<input id="abTt" type="time" value="${esc(same() ? cur.time_to : '')}"></label></div>` : ''}`;
      if (duty) { field('type'); field('place'); }
    }
    // Duty type and place: a dropdown of what was entered before, or a box for a new one
    const FIELD = { type: ['Duty type', 'For example: Invigilation'], place: ['Where (room / place)', 'For example: Room 302'] };
    function field(f, keep) {
      const el = o.querySelector(`[data-f="${f}"]`); if (!el) return;
      const now = keep != null ? keep : same() ? (f === 'type' ? cur.duty_type || cur.description : cur.duty_place) || '' : '';
      const list = dutyList(me.duty, k, f, now), none = me.duty && !list.length;
      el.innerHTML = `<label>${FIELD[f][0]}${f === 'place' ? ' <span style="font-weight:600;color:#64748b">(optional)</span>' : ''}<select data-s aria-label="${FIELD[f][0]}" ${none ? 'hidden' : ''}><option value="">${me.duty ? 'Choose' : 'Loading the earlier ones…'}</option>${list.map(l => `<option value="${esc(l)}" ${low(l) === low(now) ? 'selected' : ''}>${esc(l)}</option>`).join('')}<option value="+">+ Add new</option></select><input data-n maxlength="${f === 'type' ? 120 : 80}" placeholder="${FIELD[f][1]}" aria-label="New ${f === 'type' ? 'duty type' : 'place'}" style="margin-top:${none ? 0 : 6}px" ${none ? '' : 'hidden'}></label>`;
      const s = el.querySelector('[data-s]'), n = el.querySelector('[data-n]');
      s.onchange = () => { n.hidden = s.value !== '+'; if (!n.hidden) n.focus(); };
    }
    const picked = f => { const el = o.querySelector(`[data-f="${f}"]`); if (!el) return ''; const s = el.querySelector('[data-s]'); return (s.hidden || s.value === '+' ? el.querySelector('[data-n]').value : s.value).trim(); };
    const me = S;
    draw();
    // the list is read again each time, so what another person has just added is there; a choice already made is kept
    me.ctx.dutyOptions().then(r => r && r.success ? r.options : me.duty || []).catch(() => me.duty || []).then(l => {
      const same1 = JSON.stringify(l) === JSON.stringify(me.duty); me.duty = l; if (!o.isConnected || same1) return;
      ['type', 'place'].forEach(f => { const s = o.querySelector(`[data-f="${f}"] [data-s]`), v = picked(f); if (s && s.value !== '+' && !(s.hidden && v)) field(f, v); });
    });
    const val = id => (o.querySelector(id) || {}).value || '';
    o.addEventListener('click', e => { const c = e.target.closest('[data-k]'); if (c) { k = c.dataset.k; draw(); } });
    o.querySelector('[data-go]').onclick = e => {
      if (!k) return o.fail('Choose a reason.');
      const periods = [...o.querySelectorAll('.abPer:checked')].map(x => x.value);
      if (o.querySelector('.abPer') && !periods.length) return o.fail('Tick at least one period.');
      const duty = /^duty_/.test(k), type = picked('type');
      if (duty && type.length < 3) return o.fail('Choose the duty type, or add a new one.');
      saveReason(t.shortname, { cause: k, periods, from_period: val('#abFrom') || undefined, ...(duty ? { duty_type: type, duty_place: picked('place') } : {}), time_from: val('#abTf'), time_to: val('#abTt') }, e.target, o);
    };
  }

  // The dropdown of free teachers under the button that was pressed. old = the teacher who has the class now: picking another
  // one changes it at once. Without old it only sets the name; "Give these classes" saves.
  function drop(anchor, sn, p, old) {
    const was = document.querySelector('.abd'); if (was) { const same = was.anchor === anchor; was.close(); if (same) return; }
    const me = S, k = low(sn), o = document.createElement('div'); o.className = 'abd'; o.anchor = anchor;
    o.innerHTML = '<input type="search" placeholder="Search a name" aria-label="Search a name"><div class="ab-key"><b>Row</b> in a row · <b>Adj</b> adjustments taken · <b>Today</b> classes this day</div><div data-l role="listbox"><div class="ab-none">Looking for free teachers…</div></div>';
    const find = o.querySelector('input'), listEl = o.querySelector('[data-l]');
    const sel = old ? '' : choices(model(S.board).teacher(sn))[p] || ''; let opts = null;
    const place = () => {
      if (!anchor.isConnected) return o.close();
      const a = anchor.getBoundingClientRect(), W = document.documentElement.clientWidth, H = window.innerHeight, w = Math.min(Math.max(a.width, 370), W - 16);
      const below = H - a.bottom - 12, up = below < 240 && a.top > below;
      o.style.width = w + 'px'; o.style.left = Math.max(8, Math.min(a.right - w, W - w - 8)) + 'px'; o.style.maxHeight = Math.max(180, Math.min(360, up ? a.top - 12 : below)) + 'px';
      o.style.top = up ? 'auto' : a.bottom + 4 + 'px'; o.style.bottom = up ? H - a.top + 4 + 'px' : 'auto';
    };
    const out = e => { if (!o.contains(e.target) && !anchor.contains(e.target)) o.close(); };
    const keys = e => {
      if (e.key === 'Escape') { o.close(); if (anchor.isConnected) anchor.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const l = [...listEl.querySelectorAll('[data-s]')]; if (!l.length) return;
      e.preventDefault(); const i = l.indexOf(document.activeElement); l[Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
    };
    const leave = enter(() => o.close());
    o.close = () => { o.remove(); leave(); document.removeEventListener('mousedown', out); document.removeEventListener('keydown', keys); window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
    document.addEventListener('mousedown', out); document.addEventListener('keydown', keys); window.addEventListener('scroll', place, true); window.addEventListener('resize', place);
    const draw = () => {
      if (!opts) return;
      const q = low(find.value), show = opts.filter(x => !q || low(x.shortname).includes(q) || low(name(x.shortname)).includes(q));
      listEl.innerHTML = (old || q ? '' : `<button type="button" class="ab-l ${sel ? '' : 'on'}" data-s=""><span class="ab-nm" style="color:#64748b">Not now</span></button>`)
        + (show.map(x => teacherLine(x, x === opts[0] && !!name(x.shortname), x.shortname === sel)).join('') || `<div class="ab-none">${opts.length ? 'No free teacher with that name.' : 'No teacher is free in this period.'}</div>`);
      place();
    };
    document.body.appendChild(o); place();
    if (!S.ctx.phone()) find.focus();   // on a phone the keyboard would hide the list
    find.oninput = draw;
    const ready1 = !old && S.opts[k] && S.opts[k].of[p];
    if (ready1) { opts = ready1; draw(); }
    else S.ctx.options(p, sn, S.board.isoDate).then(r => { opts = people((r && r.options) || [], name); draw(); }).catch(() => { listEl.innerHTML = '<div class="ab-none">Could not load the teachers. Close this and try again.</div>'; });
    listEl.onclick = e => {
      const x = e.target.closest('[data-s]'); if (!x) return;
      const to = x.dataset.s; o.close();
      if (!old) { S.picks[k] = { ...(S.picks[k] || {}), [p]: to }; paint(true); return; }
      const key = k + '|' + p, iso = me.board.isoDate; me.busy.add(key); paint(true);
      const end = (txt, kind) => { me.busy.delete(key); me.ctx.toast(txt, kind); me.ctx.reload(); if (S === me) paint(true); };
      me.ctx.call('submitClassAdjustment', [sn, p, to, old, iso]).then(r => end(r && r.success ? `${p}: changed from ${old} to ${to}` : (r && r.message) || 'Could not save.', r && r.success ? 'success' : 'error')).catch(() => end(`No connection. ${p} may not be changed.`, 'error'));
    };
  }

  // the My Routine tab was opened: on a phone the board goes back to its first page
  function home() { if (S && S.ctx.phone() && (S.pick || S.tab !== 'away')) { S.pick = null; S.tab = 'away'; paint(true); } }

  window.CCPC_ADJUST = { mount, update, home, dutyList, model, suggest, people, level, busy: () => !!document.querySelector('.abm,.abd') };
})();
