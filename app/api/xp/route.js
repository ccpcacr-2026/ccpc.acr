import { guarded } from '../../../lib/staff-session.mjs';
import { setupGranted } from '../../../lib/setup-access.mjs';
import { NextResponse } from 'next/server';
import { levelFor, starSet, STAR_COUNT, STAR_COLUMNS, decorateBoard } from '../../../lib/xp-core.mjs';
import { SETUP_ACTIONS, runSetup, Refused } from '../../../lib/study-setup.mjs';

// Teacher XP. The database works the points out from the teacher's own records
// (teacher_staff.xp_entries, last defined in migration_study_xp_admin.sql);
// nothing here adds points except the active-time ping, which the database
// limits to one minute a minute. Admins set up Study Zone here: every rule's
// value, the badges' goals and names (migration_study_badges.sql), and the
// school's own badges, crowns and class reviewers
// (migration_study_zone_settings.sql, lib/study-setup.mjs).

export const dynamic = 'force-dynamic';

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_SERVICE_KEY;

async function sb(path, { method = 'GET', body, schema = 'teacher_staff' } = {}) {
  const res = await fetch(`${SB_URL}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      'Content-Type': 'application/json',
      'Accept-Profile': schema,
      'Content-Profile': schema,
      ...(method === 'PATCH' || method === 'POST' ? { Prefer: 'return=representation' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const fail = (message, status = 400) => NextResponse.json({ result: 'error', message }, { status });
const ok = data => NextResponse.json({ result: 'success', ...data });
const ACTIONS = new Set(['ping', 'total', 'status', 'get_xp', 'leaderboard', 'winners', 'get_rules', 'save_rules', 'get_goals', 'save_goals', 'history', 'student_groups', 'student_board', 'subjects', 'save_subject', 'delete_subject', ...SETUP_ACTIONS]);
const allSubjects = () => sb('subject_names?select=id,name,aliases,uses&order=name.asc');
const SUBJECT_USES = ['study', 'routine', 'exam'];
const allRules = () => sb('xp_rules?select=key,audience,label,xp,daily_cap,active&order=audience.desc,sort.asc,key.asc', { schema: 'student' });

const goalRows = audience => sb(`badge_goals?${audience ? `audience=eq.${audience}&` : ''}select=audience,track,title,unit,${STAR_COLUMNS}&order=audience.desc,sort.asc`, { schema: 'student' });

// The leaderboard shows this many teachers, then the viewer's own row if they are further down, each with a
// crown and badges. Badge numbers are kept for a minute and a half so reopening the board is quick.
const BOARD_SIZE = 100;
const BADGE_KEEP_MS = 90 * 1000;
const badgeCache = new Map();           // 'teacher:T1' / 'student:2028…' -> { at, info }
const badgeCrowns = { teacher: [], student: [] };
const goalCache = { teacher: { at: 0, rows: [] }, student: { at: 0, rows: [] } };

// Puts a crown and badges on every row of a leaderboard (rows carry `uid`).
async function withBadges(audience, board) {
  const ids = [...new Set([...(board.top || []), board.me_row].filter(Boolean).map(r => r.uid))];
  const now = Date.now();
  const key = id => `${audience}:${id}`;
  const missing = ids.filter(id => !badgeCache.has(key(id)) || now - badgeCache.get(key(id)).at > BADGE_KEEP_MS);
  try {
    if (missing.length) {
      const got = await sb('rpc/board_badges', { method: 'POST', schema: 'public', body: { p_audience: audience, p_ids: missing } });
      if (got.crowns && got.crowns.length) badgeCrowns[audience] = got.crowns;
      for (const id of missing) badgeCache.set(key(id), { at: now, info: (got.rows || {})[id] || {} });
      if (badgeCache.size > 3000) for (const [k, v] of badgeCache) if (now - v.at > BADGE_KEEP_MS) badgeCache.delete(k);
    }
    if (now - goalCache[audience].at > 5 * 60 * 1000) goalCache[audience] = { at: now, rows: await goalRows(audience) };
  } catch (e) {
    return decorateBoard(board, { crowns: [], rows: {} }, []);   // the list is still worth showing without badges
  }
  const rows = {};
  for (const id of ids) rows[id] = badgeCache.get(key(id))?.info || {};
  return decorateBoard(board, { crowns: badgeCrowns[audience], rows }, goalCache[audience].rows);
}

async function teacherBoard(me, month) {
  const board = await sb('rpc/staff_leaderboard', { method: 'POST', schema: 'public', body: { p_user: me, p_month: month, p_limit: BOARD_SIZE } });
  return withBadges('teacher', board);
}

// One measure as the badge screens use it.
const track = (g, stats) => ({
  key: g.track, title: g.title, unit: g.unit, value: Math.floor(Number(stats[g.track]) || 0), ...starSet(g),
});

// What an admin may save for one badge measure: five rising goals and five names.
function goalChange(input, current) {
  const goals = (input.goals || []).map(Number);
  const names = (input.names || []).map(n => String(n ?? '').trim().replace(/\s+/g, ' ').slice(0, 40));
  if (goals.length !== STAR_COUNT || !goals.every(g => Number.isInteger(g) && g >= 1 && g <= 10000000) || !goals.every((g, i) => i === 0 || g > goals[i - 1])) {
    return { error: `"${current.title}": give ${STAR_COUNT} whole numbers, each bigger than the one before.` };
  }
  if (names.length !== STAR_COUNT || names.some(n => !n)) return { error: `"${current.title}": every star needs a name.` };
  const next = {};
  goals.forEach((g, i) => { next[`goal${i + 1}`] = g; next[`name${i + 1}`] = names[i]; });
  return { next: Object.keys(next).every(k => String(next[k]) === String(current[k])) ? null : next };
}

// What an admin may save for one rule: a value, a daily limit (blank = none) and on/off.
function ruleChange(input, current) {
  const xp = Number(input.xp);
  const blank = input.daily_cap === null || input.daily_cap === undefined || String(input.daily_cap).trim() === '';
  const cap = blank ? null : Number(input.daily_cap);
  if (String(input.xp).trim() === '' || !Number.isFinite(xp) || Math.abs(xp) > 1000 || !Number.isInteger(xp)) {
    return { error: `"${current.label}": XP must be a whole number from -1000 to 1000.` };
  }
  if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 100000)) {
    return { error: `"${current.label}": the daily limit must be a whole number, or left blank.` };
  }
  const next = { xp, daily_cap: cap, active: !!input.active };
  const same = Number(current.xp) === next.xp && (current.daily_cap === null ? null : Number(current.daily_cap)) === next.daily_cap && current.active === next.active;
  return { next: same ? null : next };
}

// Same trust model as the rest of this app's admin routes: the client sends
// user_id and the roles are read from the database.
async function _POST(req) {
  let body;
  try { body = await req.json(); } catch { return fail('Bad request.'); }
  const { action, payload = {}, user_id } = body || {};
  if (!ACTIONS.has(action)) return fail('Unknown action.');
  if (!user_id) return fail('Please sign in again.', 401);
  const me = String(user_id);
  const roles = async () => {
    const [row] = await sb(`app_users?user_id=eq.${encodeURIComponent(me)}&select=role`);
    return row ? String(row.role || '').split(',').map(r => r.trim()) : null;
  };
  try {
    if (action === 'ping') {
      await sb('rpc/xp_ping', { method: 'POST', body: { p_user: me } });
      return ok({});
    }
    const call = (name, body) => sb(`rpc/${name}`, { method: 'POST', body, schema: 'student' });
    const mineXp = { p_audience: 'teacher', p_user: me };
    if (action === 'total') {
      // `visit`: the portal was just opened or returned to. One counts each hour.
      if (payload?.visit && (await roles())) await call('xp_visit', mineXp);
      // Also writes anything new into the XP history.
      return ok({ total: Number(await call('xp_sync', mineXp)) || 0 });
    }
    // The school's subject list: every subject dropdown reads it.
    if (action === 'subjects') return (await roles()) ? ok({ subjects: await allSubjects() }) : fail('You do not have access.', 403);
    if (action === 'history') {
      await call('xp_sync', mineXp);
      return ok({ rows: await call('xp_history', mineXp) });
    }
    if (action === 'get_xp') {
      const target = String((payload && payload.teacher_id) || me);
      if (target !== me && !(await roles())?.some(r => r === 'Admin' || r === 'Study Zone Admin' || r === 'VP')) return fail('You can only see your own XP.', 403);
      const xp = await sb('rpc/xp_summary', { method: 'POST', body: { p_user: target } });
      return ok({ ...xp, level: levelFor(xp.total, 'teacher') });
    }

    if (action === 'status') {
      // The crown, stars and rank shown in the top corner.
      const [goals, stats, board, extra] = await Promise.all([
        goalRows('teacher'),
        sb('rpc/badge_stats', { method: 'POST', body: { p_user: me } }),
        sb('rpc/xp_leaderboard', { method: 'POST', body: { p_user: me, p_month: false } }),
        call('badge_extra', { p_audience: 'teacher', p_user: me }),
      ]);
      return ok({
        total: Number(stats.xp) || 0,
        tracks: [...goals.map(g => track(g, stats)), ...(extra?.tracks || [])],
        crowns: extra?.crowns || [],
        awards: extra?.awards || [],
        rank: board.me ? { place: board.me.place, of: board.count, among: 'teachers' } : null,
        top: board.top,
      });
    }

    const mine = await roles();
    if (!mine) return fail('Please sign in again.', 401);
    if (action === 'leaderboard') {
      const month = payload?.period === 'month';
      return ok({ period: month ? 'month' : 'all', ...(await teacherBoard(me, month)) });
    }
    if (action === 'winners') return ok({ months: await sb('rpc/xp_winners', { method: 'POST', body: {} }) });

    // Every member of staff may see how the students rank.
    if (action === 'student_groups') return ok({ groups: await call('xp_groups', {}) });
    if (action === 'student_board') {
      const scope = ['section', 'class', 'wing', 'all'].includes(payload?.scope) ? payload.scope : 'all';
      const text = v => (v === null || v === undefined ? null : String(v).slice(0, 40));
      const month = payload?.period === 'month';
      const board = await call('xp_board', {
        p_scope: scope, p_wing: text(payload?.wing), p_class: text(payload?.class_name), p_session: text(payload?.session),
        p_section: text(payload?.section), p_month: month,
      });
      // a crown and badges for the first hundred (their ids stay on the server)
      const rows = (board.top || []).map((r, i) => (i < BOARD_SIZE ? { ...r, uid: r.student_id } : r));
      const head = await withBadges('student', { top: rows.slice(0, BOARD_SIZE) });
      return ok({ scope, period: month ? 'month' : 'all', ...board, top: [...head.top, ...rows.slice(BOARD_SIZE)] });
    }

    if (!setupGranted() && !mine.includes('Admin') && !mine.includes('Study Zone Admin')) return fail('Only an Admin or Study Zone Admin can change the Study Zone settings.', 403);
    if (SETUP_ACTIONS.includes(action)) return ok(await runSetup(action, payload || {}, { sb, me }));
    if (action === 'save_subject') {
      const uses = SUBJECT_USES.filter(u => (Array.isArray(payload?.uses) ? payload.uses : []).includes(u));
      const list = await allSubjects();
      if (payload?.id) {
        const row = list.find(s => s.id === Number(payload.id));
        if (!row) return fail('That subject is no longer on the list. Reload the page.');
        await sb(`subject_names?id=eq.${row.id}`, { method: 'PATCH', body: { uses } });
      } else {
        const name = String(payload?.name || '').normalize('NFC').replace(/\s+/g, ' ').trim();
        if (name.length < 2 || name.length > 80) return fail('Type the name of the subject (2 to 80 letters).');
        const key = name.toLowerCase(), same = list.find(s => s.name.toLowerCase() === key || (s.aliases || []).includes(key));
        if (same) return fail(`"${same.name}" is already on the list${same.name.toLowerCase() === key ? '' : `, and "${name}" is saved as it`}. You can change where it is used below.`);
        if (!uses.length) return fail('Choose at least one place where the subject is used.');
        await sb('subject_names', { method: 'POST', body: { name, uses, added_by: me } });
      }
      return ok({ subjects: await allSubjects() });
    }
    if (action === 'delete_subject') {
      const row = (await allSubjects()).find(s => s.id === Number(payload?.id));
      if (!row) return fail('That subject is no longer on the list. Reload the page.');
      if ((row.aliases || []).length) return fail(`"${row.name}" cannot be deleted: other spellings are saved as it. Untick its uses to hide it.`);
      await sb(`subject_names?id=eq.${row.id}`, { method: 'DELETE' });
      return ok({ subjects: await allSubjects() });
    }
    if (action === 'get_rules') return ok({ rules: await allRules() });
    if (action === 'get_goals') return ok({ goals: await goalRows() });
    if (action === 'save_goals') {
      const current = new Map((await goalRows()).map(g => [`${g.audience}/${g.track}`, g]));
      const changes = [];
      for (const input of Array.isArray(payload?.goals) ? payload.goals.slice(0, 20) : []) {
        const row = current.get(`${input?.audience}/${input?.track}`);
        if (!row) return fail('That badge no longer exists. Reload the page.');
        const { next, error } = goalChange(input, row);
        if (error) return fail(error);
        if (next) changes.push([row, next]);
      }
      const stamp = { edited_at: new Date().toISOString(), edited_by: me };
      for (const [row, next] of changes) {
        await sb(`badge_goals?audience=eq.${row.audience}&track=eq.${row.track}`, { method: 'PATCH', body: { ...next, ...stamp }, schema: 'student' });
      }
      return ok({ changed: changes.length, goals: await goalRows() });
    }

    // save_rules: check every row first, then write only the ones that changed.
    const wanted = Array.isArray(payload?.rules) ? payload.rules.slice(0, 100) : [];
    const current = new Map((await allRules()).map(r => [r.key, r]));
    const changes = [];
    for (const input of wanted) {
      const rule = current.get(String(input?.key));
      if (!rule) return fail('That XP rule no longer exists. Reload the page.');
      const { next, error } = ruleChange(input, rule);
      if (error) return fail(error);
      if (next) changes.push([rule.key, next]);
    }
    const edited = { edited_at: new Date().toISOString(), edited_by: me };
    for (const [key, next] of changes) {
      await sb(`xp_rules?key=eq.${encodeURIComponent(key)}`, { method: 'PATCH', body: { ...next, ...edited }, schema: 'student' });
    }
    return ok({ changed: changes.length, rules: await allRules() });
  } catch (e) {
    if (e instanceof Refused) return fail(e.message);
    console.error('xp', action, e);
    return fail('XP is not available right now.', 500);
  }
}

export const POST = guarded(_POST);
