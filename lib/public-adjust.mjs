// What the open page /adjustments may show of a day's board: names, classes, reason and duties. No ids or lessons. seen: has the teacher who takes the class opened the notice.
import { CAUSES, PERIODS, isDuty } from './duty-core.mjs';

const REASON = { duty_campus: 'Duty in campus', duty_outside: 'Duty outside campus' };
export function publicSection(key, label, board, directory, seen = {}) {
  const low = v => String(v || '').trim().toLowerCase();
  const names = new Map((directory || []).map(d => [low(d.shortname), d.fullName]));
  const who = sn => ({ code: String(sn || ''), name: names.get(low(sn)) || String(sn || '') });
  const at = p => { const i = PERIODS.indexOf(p); return i < 0 ? 99 : i; };
  const list = (board.adjustments || []).map(a => ({
    period: a.period, cls: String(a.originalClass || '').split(';').filter(Boolean).join(' · '), teacher: who(a.shortname),
    reason: a.permanent ? 'Permanent' : REASON[a.cause] || (CAUSES[a.cause] || {}).label || '', by: who(a.coveredBy), seen: seen[`${a.shortname}|${a.period}`] || 'none',
  })).sort((a, b) => at(a.period) - at(b.period) || a.cls.localeCompare(b.cls, undefined, { numeric: true }));
  const duties = (board.absences || []).filter(a => isDuty(a.cause)).map(a => ({
    teacher: who(a.shortname), duty: a.duty_type || a.description || '', where: a.cause === 'duty_outside' ? 'Outside campus' : 'In campus', place: a.duty_place || '',
    periods: a.periods || [], time: a.time_from || a.time_to ? `${a.time_from || ''}–${a.time_to || ''}` : '',
  }));
  return { key, label, list, duties };
}
