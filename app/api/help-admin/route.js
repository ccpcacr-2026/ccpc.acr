import { guarded } from '../../../lib/staff-session.mjs';
import { setupGranted } from '../../../lib/setup-access.mjs';
// Gyany admin screen: see every question people asked, fix or approve the saved answers, link related
// questions, edit the help topics and the chat's limits. Admins may do everything. Other people may only read the
// history and answer questions when an Admin gave them access (System > Module Access, or a per-person grant on
// "AI & Gyany"); settings, topics, AI limits and the access list stay Admin-only.
import { NextResponse } from 'next/server';
import * as H from '../../../lib/help-core.mjs';
import * as E from '../../../lib/help-engine.mjs';

export const dynamic = 'force-dynamic';

const enc = encodeURIComponent;
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
const num = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const PORTALS = ['teachers', 'students', 'both'];

class Refusal extends Error { constructor(m, s = 400) { super(m); this.status = s; } }

const ALL_ROLES = ['Teacher', 'Staff', 'HR', 'Principal', 'VP', 'Admin', 'Cord', 'Admission Admin', 'Student Portal Admin', 'Canteen Admin', 'Inventory Admin', 'Accounts Admin', 'Class Teacher', 'Registration Admin', 'Study Zone Admin'];
const MODULE = 'help_chat';
// What a person with access (not an Admin) may do: read the history and deal with the questions.
const REVIEW_ACTIONS = new Set(['me', 'stats', 'user_list', 'user_chat', 'log_list', 'answer_log', 'resolve_log', 'suggestion_list', 'suggestion_status', 'advice_get', 'faq_list', 'faq_save', 'faq_status', 'link_list']);
const SETTING = async keys => {
  const rows = await E.sb(`system_settings?key=in.(${keys.join(',')})&select=key,value`, { schema: 'teacher_staff' }).catch(() => []);
  const out = {}; (rows || []).forEach(r => { out[r.key] = r.value || {}; });
  return out;
};

// Who is asking, and may they do this? Checked fresh on every call: hiding the menu link is only a convenience.
async function requireAccess(userId, action) {
  const id = String(userId || '').trim().slice(0, 40);
  if (!id) throw new Refusal('Please sign in.', 401);
  const [row] = await E.sb(`app_users?user_id=eq.${enc(id)}&select=role`, { schema: 'teacher_staff' });
  const roles = row ? String(row.role || '').split(',').map(r => r.trim()).filter(Boolean) : [];
  if (roles.includes('Admin')) return { id, admin: true };
  if (row && setupGranted()) return { id, admin: false };
  if (!row || !REVIEW_ACTIONS.has(action)) throw new Refusal('Admin access required.', 403);
  const st = await SETTING(['module_visibility', 'user_module_permissions']);
  const allowedRoles = Array.isArray((st.module_visibility || {})[MODULE]) ? st.module_visibility[MODULE] : ['Admin'];
  const grant = ((st.user_module_permissions || {})[id] || {})[MODULE];
  if (roles.some(r => allowedRoles.includes(r)) || (grant && grant.view)) return { id, admin: false };
  throw new Refusal('You do not have access to this. Ask an Admin to give you access.', 403);
}

// Strip what a column filter must never contain (the value goes inside a PostgREST filter).
const safeLike = v => clip(v, 80).replace(/[^\p{L}\p{N}\p{M} ]+/gu, ' ').trim();

// Names for the people who asked (staff from the staff list, students from the student list).
async function namesFor(askers) {
  const out = new Map();
  const ids = p => [...new Set(askers.filter(a => a.startsWith(p)).map(a => a.slice(2).replace(/[^\w.-]/g, '')))].filter(Boolean);
  const t = ids('t:'), s = ids('s:');
  const [tr, sr] = await Promise.all([
    t.length ? E.sb(`users_profile?teacher_id=in.(${t.join(',')})&select=teacher_id,full_name`, { schema: 'teacher_staff' }).catch(() => []) : [],
    s.length ? E.sb(`students_data?student_id=in.(${s.join(',')})&select=student_id,student_name,class,section,roll`, { schema: 'student' }).catch(() => []) : [],
  ]);
  tr.forEach(r => out.set('t:' + r.teacher_id, { id: r.teacher_id, name: r.full_name }));
  sr.forEach(r => out.set('s:' + r.student_id, { id: r.student_id, name: r.student_name, detail: [r.class && 'Class ' + r.class, r.section, r.roll && 'Roll ' + r.roll].filter(Boolean).join(' · ') }));
  askers.forEach(a => { if (!out.has(a)) out.set(a, { id: a.slice(2), name: '' }); });
  return out;
}
const who = (m, a) => ({ asker: a, user_id: (m.get(a) || {}).id || a.slice(2), name: (m.get(a) || {}).name || '', detail: (m.get(a) || {}).detail || '' });

const ASKER = /^[ts]:[\w.-]{1,40}$/;
async function menuRules() {
  const [row] = await E.sb('ai_settings?key=eq.gyany_menus&select=value').catch(() => []);
  return (row && row.value) || {};
}
const limitOrNull = v => (v === '' || v == null ? null : Math.min(Math.max(Math.round(Number(v)), 0), 500));

const ACTIONS = {
  // Lets the screen show only what this person may use.
  async me(p, id, acc) { return { admin: !!acc.admin }; },

  // Menu access: which portal menus Gyany may help with. Rules: everyone in a portal, a staff role, or one person.
  // Stored as the menus Gyany may NOT help with (ai_settings key gyany_menus). Each wider rule adds to the narrower ones.
  async menus_get(p) {
    const rules = await menuRules();
    const scope = ['all', 'role', 'user'].includes(p.scope) ? p.scope : 'all';
    const asker = scope === 'user' ? clip(p.asker, 60) : '';
    if (scope === 'user' && !ASKER.test(asker)) throw new Refusal('Choose a person first.');
    const portal = scope === 'user' ? (asker.startsWith('s:') ? 'students' : 'teachers') : (scope === 'role' ? 'teachers' : (p.portal === 'students' ? 'students' : 'teachers'));
    const role = scope === 'role' ? clip(p.role, 40) : '';
    if (scope === 'role' && !ALL_ROLES.includes(role)) throw new Refusal('Choose a role first.');
    const keys = new Set(H.menuKeys(portal));
    const own = (scope === 'all' ? (rules.all || {})[portal] : scope === 'role' ? (rules.roles || {})[role] : (rules.users || {})[asker]) || [];
    const inherited = new Set((rules.all || {})[portal] || []);
    if (scope === 'user' && portal === 'teachers') {
      const [u] = await E.sb(`app_users?user_id=eq.${enc(asker.slice(2).replace(/[^\w.-]/g, ''))}&select=role`, { schema: 'teacher_staff' }).catch(() => []);
      String((u && u.role) || '').split(',').map(r => r.trim()).forEach(r => ((rules.roles || {})[r] || []).forEach(k => inherited.add(k)));
    }
    const userIds = Object.entries(rules.users || {}).filter(([, v]) => Array.isArray(v) && v.length).map(([k]) => k).filter(k => ASKER.test(k));
    const names = userIds.length ? await namesFor(userIds) : new Map();
    const summary = {
      all: { teachers: ((rules.all || {}).teachers || []).length, students: ((rules.all || {}).students || []).length },
      roles: Object.entries(rules.roles || {}).filter(([, v]) => Array.isArray(v) && v.length).map(([role, v]) => ({ role, count: v.length })),
      users: userIds.map(k => ({ asker: k, name: (names.get(k) || {}).name || '', user_id: k.slice(2), count: rules.users[k].length })),
    };
    return { portal, scope, role, asker, menus: H.MENUS[portal].map(([key, label]) => ({ key, label })), own: own.filter(k => keys.has(k)), inherited: [...inherited].filter(k => keys.has(k)), roles: ALL_ROLES, summary };
  },
  async menus_save(p) {
    const rules = await menuRules();
    const scope = ['all', 'role', 'user'].includes(p.scope) ? p.scope : 'all';
    const asker = scope === 'user' ? clip(p.asker, 60) : '';
    if (scope === 'user' && !ASKER.test(asker)) throw new Refusal('Choose a person first.');
    const portal = scope === 'user' ? (asker.startsWith('s:') ? 'students' : 'teachers') : (scope === 'role' ? 'teachers' : (p.portal === 'students' ? 'students' : 'teachers'));
    const role = scope === 'role' ? clip(p.role, 40) : '';
    if (scope === 'role' && !ALL_ROLES.includes(role)) throw new Refusal('Choose a role first.');
    const keys = new Set(H.menuKeys(portal));
    const blocked = [...new Set((Array.isArray(p.blocked) ? p.blocked : []).map(String).filter(k => keys.has(k)))];
    const next = { all: { ...(rules.all || {}) }, roles: { ...(rules.roles || {}) }, users: { ...(rules.users || {}) } };
    const put = (obj, key) => { if (blocked.length) obj[key] = blocked; else delete obj[key]; };
    if (scope === 'all') put(next.all, portal); else if (scope === 'role') put(next.roles, role); else put(next.users, asker);
    await E.sb('ai_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key: 'gyany_menus', value: next, updated_at: new Date().toISOString() } });
    E.forget();
    return ACTIONS.menus_get({ scope, portal, role, asker });
  },

  // Who may open the AI & Gyany section: roles from the Module Access list plus people given access one by one.
  async access_get() {
    const st = await SETTING(['module_visibility', 'user_module_permissions']);
    const roles = (Array.isArray((st.module_visibility || {})[MODULE]) ? st.module_visibility[MODULE] : ['Admin']).filter(r => r !== 'Admin' && ALL_ROLES.includes(r));
    const ids = Object.entries(st.user_module_permissions || {}).filter(([, m]) => m && m[MODULE] && m[MODULE].view).map(([k]) => k).filter(k => /^[\w.-]{1,40}$/.test(k));
    const names = ids.length ? await E.sb(`users_profile?teacher_id=in.(${ids.join(',')})&select=teacher_id,full_name`, { schema: 'teacher_staff' }).catch(() => []) : [];
    const nm = new Map(names.map(r => [String(r.teacher_id), r.full_name]));
    return { roles, all_roles: ALL_ROLES.filter(r => r !== 'Admin'), people: ids.map(k => ({ user_id: k, name: nm.get(k) || '' })) };
  },
  async access_save(p, adminId) {
    const st = await SETTING(['module_visibility', 'user_module_permissions']);
    const put = (key, value) => E.sb('system_settings?on_conflict=key', { schema: 'teacher_staff', method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key, value } });
    if (Array.isArray(p.roles)) {
      const roles = [...new Set(p.roles.map(r => String(r)).filter(r => ALL_ROLES.includes(r) && r !== 'Admin'))];
      await put('module_visibility', { ...(st.module_visibility || {}), [MODULE]: ['Admin', ...roles] });
    }
    const add = String(p.add || '').trim(), remove = String(p.remove || '').trim();
    if (add || remove) {
      const perms = { ...(st.user_module_permissions || {}) };
      if (add) {
        if (!/^[\w.-]{1,40}$/.test(add)) throw new Refusal('That user ID does not look right.');
        const [u] = await E.sb(`app_users?user_id=eq.${enc(add)}&select=user_id`, { schema: 'teacher_staff' });
        if (!u) throw new Refusal('No staff member has that user ID.');
        perms[add] = { ...(perms[add] || {}), [MODULE]: { view: true, edit: false, delete: false } };
      }
      if (remove && perms[remove]) { const m = { ...perms[remove] }; delete m[MODULE]; perms[remove] = m; }
      await put('user_module_permissions', perms);
    }
    return ACTIONS.access_get();
  },

  // Find any staff member or student to set their AI rules, even if they never used the chat.
  async person_search(p) {
    const s = safeLike(p.q);
    if (s.length < 2) return { items: [] };
    const [t, st] = await Promise.all([
      E.sb(`users_profile?or=(full_name.ilike.*${enc(s)}*,teacher_id.eq.${enc(s)})&select=teacher_id,full_name&limit=8`, { schema: 'teacher_staff' }).catch(() => []),
      E.sb(`students_data?or=(student_name.ilike.*${enc(s)}*,student_id.eq.${enc(s)})&select=student_id,student_name,class,section,roll&limit=8`, { schema: 'student' }).catch(() => []),
    ]);
    return { items: [
      ...t.map(r => ({ asker: 't:' + r.teacher_id, user_id: r.teacher_id, name: r.full_name, detail: 'Staff' })),
      ...st.map(r => ({ asker: 's:' + r.student_id, user_id: r.student_id, name: r.student_name, detail: ['Student', r.class && 'Class ' + r.class, r.section].filter(Boolean).join(' · ') })),
    ] };
  },

  // Who uses the AI and who has personal rules: people with a rule, plus the heaviest users of the last 30 days.
  async ai_user_list() {
    const since = new Date(Date.now() - 30 * 24 * 3600e3).toISOString();
    const [rules, chat, lesson] = await Promise.all([
      E.sb('ai_user_rules?select=*&limit=500'),
      E.sb(`help_log?at=gte.${enc(since)}&source=neq.chat&select=asker,source&limit=30000`),
      E.sb(`ai_usage?at=gte.${enc(since)}&ok=eq.true&select=asker&limit=30000`),
    ]);
    const by = new Map();
    const row = a => { if (!by.has(a)) by.set(a, { asker: a, chat_questions: 0, chat_ai: 0, lesson: 0, rule: null }); return by.get(a); };
    chat.forEach(r => { const u = row(r.asker); u.chat_questions++; if (r.source === 'ai' || r.source === 'general') u.chat_ai++; });
    lesson.forEach(r => { row(r.asker).lesson++; });
    rules.forEach(r => { row(r.asker).rule = r; });
    const all = [...by.values()];
    const top = all.filter(u => !u.rule).sort((a, b) => (b.chat_ai + b.lesson) - (a.chat_ai + a.lesson)).filter(u => u.chat_ai + u.lesson > 0).slice(0, 30);
    const list = all.filter(u => u.rule).concat(top);
    const names = await namesFor(list.map(u => u.asker));
    return { items: list.map(u => ({ ...u, ...who(names, u.asker) })) };
  },
  async ai_rule_save(p, admin) {
    const asker = clip(p.asker, 60);
    if (!ASKER.test(asker)) throw new Refusal('Unknown person.');
    const staff = asker.startsWith('t:');
    const row = {
      asker, chat_ai_blocked: !!p.chat_ai_blocked, chat_per_hour: limitOrNull(p.chat_per_hour),
      lesson_blocked: staff && !!p.lesson_blocked, lesson_per_day: staff ? limitOrNull(p.lesson_per_day) : null,
      note: clip(p.note, 200).trim() || null, updated_at: new Date().toISOString(), updated_by: admin,
    };
    const plain = !row.chat_ai_blocked && row.chat_per_hour === null && !row.lesson_blocked && row.lesson_per_day === null && !row.note;
    if (plain) await E.sb(`ai_user_rules?asker=eq.${enc(asker)}`, { method: 'DELETE', prefer: 'return=minimal' });
    else await E.sb('ai_user_rules?on_conflict=asker', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: row });
    E.forget();
    return { removed: plain };
  },
  async ai_rule_get(p) {
    const asker = clip(p.asker, 60);
    if (!ASKER.test(asker)) throw new Refusal('Unknown person.');
    const since = new Date(Date.now() - 30 * 24 * 3600e3).toISOString();
    const [[rule], chat, lesson, names, [def], [hl]] = await Promise.all([
      E.sb(`ai_user_rules?asker=eq.${enc(asker)}&select=*`),
      E.sb(`help_log?asker=eq.${enc(asker)}&at=gte.${enc(since)}&source=neq.chat&select=source&limit=5000`),
      E.sb(`ai_usage?asker=eq.${enc(asker)}&ok=eq.true&at=gte.${enc(since)}&select=id&limit=5000`),
      namesFor([asker]),
      E.sb('ai_settings?key=eq.ai_use&select=value'),
      E.sb('ai_settings?key=eq.help_chat&select=value'),
    ]);
    return {
      person: who(names, asker), rule: rule || null,
      usage: { chat_questions: chat.length, chat_ai: chat.filter(r => r.source === 'ai' || r.source === 'general').length, lesson: lesson.length },
      defaults: { lesson_per_day: Number(def && def.value && def.value.lesson_per_day) || 20, chat_per_hour: Number(hl && hl.value && hl.value.per_person_hour) || 20 },
    };
  },

  // Everyone who has used the chat, most recent first (name, role, how many questions, last time).
  async user_list(p) {
    const rows = await E.sb('help_log?select=asker,role_label,portal,at,source,rating&order=id.desc&limit=30000');
    const by = new Map();
    for (const r of rows) {
      const u = by.get(r.asker) || { asker: r.asker, role_label: r.role_label, portal: r.portal, count: 0, unknown: 0, not_helpful: 0, last_at: r.at };
      if (r.source !== 'chat') u.count++;
      if (r.source === 'unknown') u.unknown++; if (r.rating === -1) u.not_helpful++;
      by.set(r.asker, u);
    }
    const list = [...by.values()];
    const names = await namesFor(list.map(u => u.asker));
    let items = list.map(u => ({ ...u, ...who(names, u.asker) }));
    const s = safeLike(p.search).toLowerCase();
    if (s) items = items.filter(u => `${u.name} ${u.user_id} ${u.role_label} ${u.detail}`.toLowerCase().includes(s));
    if (['teachers', 'students'].includes(p.portal)) items = items.filter(u => u.portal === p.portal);
    return { items: items.slice(0, 300), total: items.length };
  },

  // One person's whole chat (the newest 3000 lines if it is longer), oldest first. Lines they cleared from their own screen are included and marked.
  async user_chat(p) {
    const asker = clip(p.asker, 60);
    if (!/^[ts]:[\w.-]+$/.test(asker)) throw new Refusal('Unknown person.');
    const items = await E.sb(`help_log?asker=eq.${enc(asker)}&select=id,at,question,answer,source,ai_model,rating,feedback,resolved,user_cleared,faq_id&order=id.desc&limit=3000`);
    items.reverse();
    const names = await namesFor([asker]);
    return { person: who(names, asker), items };
  },

  async stats() {
    const since = new Date(Date.now() - 30 * 24 * 3600e3).toISOString();
    const rows = await E.sb(`help_log?at=gte.${enc(since)}&source=neq.chat&select=source,rating,resolved,suggestion_status&limit=20000`);
    const c = k => rows.filter(r => r.source === k).length;
    const faqs = await E.sb('help_faq?select=id,status,ask_count,served_count&limit=5000');
    const [st] = await E.sb('ai_settings?key=eq.help_chat_status&select=value');
    return {
      ai_status: (Array.isArray((await E.loadRules()).ai_order) && !(await E.loadRules()).ai_order.length) ? { off: true } : ((st && st.value) || null),
      days: 30, questions: rows.length, from_saved: c('faq'), from_topic: c('topic'), from_ai: c('ai') + c('general'),
      suggestions: rows.filter(r => r.suggestion_status === 'new').length,
      unknown: rows.filter(r => r.source === 'unknown' && !r.resolved).length, refused: c('refused'), limited: c('limit'),
      helpful: rows.filter(r => r.rating === 1).length, not_helpful: rows.filter(r => r.rating === -1).length,
      saved_answers: faqs.length, approved: faqs.filter(f => f.status === 'approved').length, blocked: faqs.filter(f => f.status === 'blocked').length,
      served_without_ai: faqs.reduce((n, f) => n + (f.served_count || 0), 0),
    };
  },

  // Everything people asked. filter: all | unknown | unhelpful | ai | faq | refused
  async log_list(p) {
    const limit = Math.min(num(p.limit) || 40, 100), offset = Math.max(Number(p.offset) || 0, 0);
    const f = [];
    if (!p.filter || p.filter === 'all') f.push('source=neq.chat');
    if (p.filter === 'unknown') f.push('source=eq.unknown', 'resolved=eq.false');
    else if (p.filter === 'unhelpful') f.push('rating=eq.-1');
    else if (p.filter === 'helpful') f.push('rating=eq.1');
    else if (['ai', 'general', 'faq', 'topic', 'refused', 'limit'].includes(p.filter)) f.push(`source=eq.${p.filter}`);
    if (['teachers', 'students'].includes(p.portal)) f.push(`portal=eq.${p.portal}`);
    const s = safeLike(p.search);
    if (s) f.push(`question=ilike.*${enc(s)}*`);
    const items = await E.sb(`help_log?${f.concat(['select=id,at,portal,asker,role_label,question,answer,source,ai_model,faq_id,rating,feedback,resolved', 'order=id.desc', `limit=${limit + 1}`, `offset=${offset}`]).join('&')}`);
    const page = items.slice(0, limit);
    const names = await namesFor([...new Set(page.map(r => r.asker))]);
    return { items: page.map(r => ({ ...r, ...who(names, r.asker) })), more: items.length > limit };
  },

  // An unanswered question: write the answer here and it becomes an approved saved answer.
  async answer_log(p, admin) {
    const id = num(p.log_id), answer = clip(p.answer, 1800).trim();
    if (answer.length < 3) throw new Refusal('Write the answer.');
    const [log] = await E.sb(`help_log?id=eq.${id}&select=id,portal,question`);
    if (!log) throw new Refusal('Question not found.', 404);
    const [faq] = await E.sb('help_faq', { method: 'POST', body: { portal: log.portal, question: clip(log.question, 400), q_norm: H.normQuestion(log.question), answer, source: 'admin', status: 'approved' } });
    await E.sb(`help_log?id=eq.${id}`, { method: 'PATCH', prefer: 'return=minimal', body: { resolved: true, faq_id: faq.id } });
    E.forget();
    return { faq };
  },
  async resolve_log(p) {
    await E.sb(`help_log?id=eq.${num(p.log_id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { resolved: true } });
    return {};
  },

  // Ideas, complaints and feature requests people wrote in the chat. status: new | done | dismissed | all
  async suggestion_list(p) {
    const f = ['suggestion=not.is.null'];
    if (['new', 'done', 'dismissed'].includes(p.status)) f.push(`suggestion_status=eq.${p.status}`);
    const items = await E.sb(`help_log?${f.concat(['select=id,at,portal,asker,role_label,question,suggestion,suggestion_status,source', 'order=id.desc', 'limit=200']).join('&')}`);
    const names = await namesFor([...new Set(items.map(r => r.asker))]);
    return { items: items.map(r => ({ ...r, ...who(names, r.asker) })) };
  },
  async suggestion_status(p) {
    if (!['new', 'done', 'dismissed'].includes(p.status)) throw new Refusal('Unknown status.');
    await E.sb(`help_log?id=eq.${num(p.id)}&suggestion=not.is.null`, { method: 'PATCH', prefer: 'return=minimal', body: { suggestion_status: p.status } });
    return {};
  },
  // What to improve, in plain words, written by AI from the ideas, unanswered and thumbs-down questions. Kept for later.
  async advice_get() {
    const [row] = await E.sb('ai_settings?key=eq.help_chat_advice&select=value');
    return { advice: (row && row.value) || null };
  },
  async advice_run() {
    const since = new Date(Date.now() - 60 * 24 * 3600e3).toISOString();
    const [sug, unk, dis] = await Promise.all([
      E.sb(`help_log?suggestion=not.is.null&suggestion_status=eq.new&select=suggestion&order=id.desc&limit=80`),
      E.sb(`help_log?source=eq.unknown&resolved=eq.false&at=gte.${enc(since)}&select=question&order=id.desc&limit=60`),
      E.sb(`help_log?rating=eq.-1&at=gte.${enc(since)}&select=question&order=id.desc&limit=40`),
    ]);
    let text;
    try { text = await E.advise({ suggestions: sug.map(r => r.suggestion), unknown: unk.map(r => r.question), disliked: dis.map(r => r.question) }); }
    catch (e) { throw new Refusal('No AI is available to write the summary. Check where AI is used and the keys under AI & Gyany > AI settings.'); }
    const value = { at: new Date().toISOString(), text, counts: { suggestions: sug.length, unknown: unk.length, disliked: dis.length } };
    await E.sb('ai_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key: 'help_chat_advice', value, updated_at: value.at } });
    return { advice: value };
  },

  // Saved answers. filter: all | auto | approved | blocked | disliked
  async faq_list(p) {
    const f = [];
    if (['auto', 'approved', 'blocked'].includes(p.filter)) f.push(`status=eq.${p.filter}`);
    if (p.filter === 'disliked') f.push('down=gt.0');
    if (PORTALS.includes(p.portal) && p.portal !== 'both') f.push(`portal=eq.${p.portal}`);
    const s = safeLike(p.search);
    if (s) f.push(`or=(question.ilike.*${enc(s)}*,answer.ilike.*${enc(s)}*)`);
    const items = await E.sb(`help_faq?${f.concat(['select=id,created_at,portal,question,answer,source,status,ask_count,served_count,up,down,last_asked_at', 'order=ask_count.desc,id.desc', 'limit=200']).join('&')}`);
    return { items };
  },
  async faq_save(p) {
    const question = clip(p.question, 400).trim(), answer = clip(p.answer, 1800).trim();
    if (question.length < 3 || answer.length < 3) throw new Refusal('Write both the question and the answer.');
    if (H.cleanAnswer(answer) === null) throw new Refusal('This answer mentions technical words (code, servers or keys). Rewrite it in plain language.');
    const portal = PORTALS.includes(p.portal) ? p.portal : 'both';
    const status = ['auto', 'approved', 'blocked'].includes(p.status) ? p.status : 'approved';
    const row = { portal, question, q_norm: H.normQuestion(question), answer, status, updated_at: new Date().toISOString() };
    let faq;
    if (num(p.id)) [faq] = await E.sb(`help_faq?id=eq.${num(p.id)}`, { method: 'PATCH', body: row });
    else [faq] = await E.sb('help_faq', { method: 'POST', body: { ...row, source: 'admin' } });
    E.forget();
    return { faq };
  },
  async faq_status(p) {
    if (!['auto', 'approved', 'blocked'].includes(p.status)) throw new Refusal('Unknown status.');
    await E.sb(`help_faq?id=eq.${num(p.id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: p.status, updated_at: new Date().toISOString() } });
    E.forget();
    return {};
  },
  async faq_delete(p) {
    await E.sb(`help_faq?id=eq.${num(p.id)}`, { method: 'DELETE', prefer: 'return=minimal' });
    E.forget();
    return {};
  },

  // Related questions of one saved answer (learned and admin-made)
  async link_list(p) {
    const links = await E.sb(`help_links?from_id=eq.${num(p.id)}&select=to_id,strength,manual,hidden&order=manual.desc,strength.desc&limit=30`);
    if (!links.length) return { items: [] };
    const qs = await E.sb(`help_faq?id=in.(${links.map(l => l.to_id).join(',')})&select=id,question`);
    const name = new Map(qs.map(q => [q.id, q.question]));
    return { items: links.map(l => ({ ...l, question: name.get(l.to_id) || '' })) };
  },
  async link_add(p) {
    const a = num(p.from_id), b = num(p.to_id);
    if (!a || !b || a === b) throw new Refusal('Choose two different questions.');
    await E.sb('help_links?on_conflict=from_id,to_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: [
      { from_id: a, to_id: b, manual: true, hidden: false, strength: 1 }, { from_id: b, to_id: a, manual: true, hidden: false, strength: 1 }] });
    return {};
  },
  async link_hide(p) {
    const a = num(p.from_id), b = num(p.to_id);
    await E.sb(`help_links?or=(and(from_id.eq.${a},to_id.eq.${b}),and(from_id.eq.${b},to_id.eq.${a}))`, { method: 'PATCH', prefer: 'return=minimal', body: { hidden: !!p.hidden } });
    return {};
  },

  // Help topics: the only facts the AI may use
  async kb_list() {
    return { items: await E.sb('help_kb?select=id,portal,topic,body,keywords,active,updated_at&order=portal.asc,topic.asc&limit=500') };
  },
  async kb_save(p) {
    const topic = clip(p.topic, 120).trim(), body = clip(p.body, 3000).trim();
    if (topic.length < 2 || body.length < 5) throw new Refusal('Write the topic name and its explanation.');
    const row = { portal: PORTALS.includes(p.portal) ? p.portal : 'both', topic, body, keywords: clip(p.keywords, 400).trim(), active: p.active !== false, updated_at: new Date().toISOString() };
    let kb;
    if (num(p.id)) [kb] = await E.sb(`help_kb?id=eq.${num(p.id)}`, { method: 'PATCH', body: row });
    else [kb] = await E.sb('help_kb', { method: 'POST', body: row });
    E.forget();
    return { kb };
  },
  async kb_delete(p) {
    await E.sb(`help_kb?id=eq.${num(p.id)}`, { method: 'DELETE', prefer: 'return=minimal' });
    E.forget();
    return {};
  },

  async settings_get() {
    return { rules: await E.loadRules() };
  },
  async settings_save(p) {
    const r = p.rules || {};
    const value = {
      enabled: r.enabled !== false,
      screen_aware: r.screen_aware !== false,
      general_staff: r.general_staff !== false,
      general_students: r.general_students === true,
      general_limit: Number.isFinite(parseInt(r.general_limit, 10)) ? Math.min(Math.max(parseInt(r.general_limit, 10), 0), 50) : 3,
      general_hours: Math.min(Math.max(parseInt(r.general_hours, 10) || 3, 1), 72),
      per_person_hour: Math.min(Math.max(Number(r.per_person_hour) || 20, 3), 200),
      ai_daily_cap: Math.min(Math.max(Number(r.ai_daily_cap) || 400, 0), 5000),
      reuse_after: Math.min(Math.max(Number(r.reuse_after) || 2, 1), 20),
      match_min: Math.min(Math.max(Number(r.match_min) || 0.78, 0.5), 0.98),
      ai_order: ({ off: [], both: ['claude-haiku', 'gemini-flash'], gemini_first: ['gemini-flash', 'claude-haiku'], haiku: ['claude-haiku'], gemini: ['gemini-flash'] })[r.ai_choice] || ['claude-haiku', 'gemini-flash'],
    };
    await E.sb('ai_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { key: 'help_chat', value, updated_at: new Date().toISOString() } });
    E.forget();
    return { rules: value };
  },
};

async function _POST(request) {
  try {
    const body = await request.json();
    const handler = Object.prototype.hasOwnProperty.call(ACTIONS, body.action) ? ACTIONS[body.action] : null;
    if (!handler) throw new Refusal('Unknown action.', 404);
    const acc = await requireAccess(body.user_id, body.action);
    return NextResponse.json({ result: 'success', ...(await handler(body.payload || {}, acc.id, acc)) });
  } catch (err) {
    if (err instanceof Refusal) return NextResponse.json({ result: 'error', message: err.message }, { status: err.status });
    console.error('help-admin error', err.message);
    return NextResponse.json({ result: 'error', message: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}

export const POST = guarded(_POST);
