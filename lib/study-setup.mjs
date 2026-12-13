// Study Zone Settings: the school's own badges and crowns, badges given by
// hand, and class reviewers. Used by app/api/xp/route.js, which checks that the
// caller is an Admin first.

export const SETUP_ACTIONS = ['get_setup', 'save_badge', 'save_crown', 'award_badge', 'remove_award', 'find_students', 'set_reviewer'];
export class Refused extends Error {}
export const REVIEW_ROLES = ['card', 'question', 'quiz'];

const enc = v => encodeURIComponent(v);
const one = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const whole = v => (Number.isInteger(Number(v)) && String(v).trim() !== '' ? Number(v) : NaN);

// What an automatic badge can count: one kind of XP entry. Time spent is left
// out (the built-in "minutes" badge covers it).
const EXTRA_MEASURES = { student: [['exam', 'Quizzes with a counted result']], teacher: [] };
const MEASURE_NAMES = {
  t_active: 'Days active in the portal', t_attendance: 'Days of attendance recorded',
  t_profile: 'Profile fields filled', profile: 'Profile fields filled',
  t_card_picture: 'Flashcards with pictures', card_picture: 'Flashcards with pictures',
};
const NOT_COUNTABLE = new Set(['exam_mark', 'exam_negative', 'study_minute']);

const ORDER = ['nursery', 'kg', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const rank = c => { const i = ORDER.indexOf(String(c).toLowerCase()); return i < 0 ? ORDER.length : i; };
export const schoolOrder = classes => [...new Set(classes)].sort((a, b) => rank(a) - rank(b) || String(a).localeCompare(String(b)));

export const measuresFrom = rules => ['teacher', 'student'].flatMap(audience => [
  ...EXTRA_MEASURES[audience].map(([key, label]) => ({ audience, key, label, active: true })),
  ...rules.filter(r => r.audience === audience && !NOT_COUNTABLE.has(r.key))
    .map(r => ({ audience, key: r.key, label: MEASURE_NAMES[r.key] || r.label, active: r.active })),
]);

const audienceOf = v => {
  if (v !== 'student' && v !== 'teacher') throw new Refused('Choose teachers or students.');
  return v;
};

export function cleanBadge(input, measures) {
  const audience = audienceOf(input.audience);
  const kind = input.kind === 'award' ? 'award' : 'auto';
  const title = one(input.title, 40);
  if (!title) throw new Refused('Give the badge a name.');
  const badge = { audience, kind, title, icon: Array.from(one(input.icon, 16)).slice(0, 4).join('') || '🏅', about: one(input.about, 160), active: input.active !== false };
  if (kind === 'award') return badge;
  const measure = measures.find(m => m.audience === audience && m.key === input.measure);
  if (!measure) throw new Refused('Choose what the badge counts.');
  const goals = (input.goals || []).map(whole);
  if (goals.length !== 5 || !(goals[0] >= 1 && goals.every((g, i) => i === 0 || g > goals[i - 1]) && goals[4] <= 10000000)) {
    throw new Refused('Give five whole numbers, each bigger than the one before.');
  }
  const names = (input.names || []).map(n => one(n, 40));
  if (names.length !== 5 || names.some(n => !n)) throw new Refused('Every star needs a name.');
  return {
    ...badge, measure: measure.key, unit: one(input.unit, 20),
    goal1: goals[0], goal2: goals[1], goal3: goals[2], goal4: goals[3], goal5: goals[4],
    name1: names[0], name2: names[1], name3: names[2], name4: names[3], name5: names[4],
  };
}

export function cleanCrown(input) {
  const audience = audienceOf(input.audience);
  const name = one(input.name, 40);
  const color = String(input.color || '').trim().toLowerCase();
  const stars = whole(input.stars_needed);
  if (!name) throw new Refused('Give the crown a name.');
  if (!/^#[0-9a-f]{6}$/.test(color)) throw new Refused(`"${name}": choose a colour.`);
  if (!(stars >= 1 && stars <= 999)) throw new Refused(`"${name}": the stars needed must be a whole number from 1 to 999.`);
  return { audience, name, color, stars_needed: stars, active: input.active !== false };
}

export async function runSetup(action, payload, { sb, me }) {
  const study = (path, options) => sb(path, { schema: 'student', ...options });
  const staffName = async id => (await sb(`users_profile?teacher_id=eq.${enc(id)}&select=full_name`))[0]?.full_name || id;
  const stamp = () => ({ edited_at: new Date().toISOString(), edited_by: me });
  const rules = () => study('xp_rules?select=key,audience,label,active&order=audience.desc,sort.asc,key.asc');

  if (action === 'get_setup') {
    const [badges, crowns, awards, reviewers, users, profiles, ruleRows, groups] = await Promise.all([
      study('custom_badges?select=*&order=id.asc'),
      study('crowns?select=*&order=audience.desc,stars_needed.asc,id.asc'),
      study('badge_awards?removed_at=is.null&select=id,badge_id,user_id,reason,awarded_at,awarded_by_name&order=awarded_at.desc,id.desc&limit=200'),
      study('reviewers?select=role,teacher_id,class_name&order=teacher_id.asc,role.asc'),
      sb('app_users?select=user_id,role&limit=1000'),
      sb('users_profile?select=teacher_id,full_name,designation&limit=2000'),
      rules(),
      study('rpc/xp_groups', { method: 'POST', body: {} }),
    ]);
    const profile = new Map(profiles.map(p => [String(p.teacher_id), p]));
    const staff = users.filter(u => String(u.role || '').trim())
      .map(u => ({ id: String(u.user_id), name: profile.get(String(u.user_id))?.full_name || String(u.user_id), designation: profile.get(String(u.user_id))?.designation || '' }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const studentIds = [...new Set(awards.filter(w => badges.some(b => b.id === w.badge_id && b.audience === 'student')).map(w => w.user_id))];
    const students = studentIds.length
      ? await study(`students_data?student_id=in.(${studentIds.map(id => `"${enc(id)}"`).join(',')})&select=student_id,student_name,class,section`) : [];
    const names = new Map([...staff.map(s => [s.id, s.name]), ...students.map(s => [String(s.student_id), `${s.student_name} (${[s.class, s.section].filter(Boolean).join(' ')})`])]);
    return {
      badges, crowns, staff, reviewers,
      awards: awards.map(w => ({ ...w, name: names.get(String(w.user_id)) || w.user_id })),
      measures: measuresFrom(ruleRows),
      classes: schoolOrder((groups || []).map(g => g.class).filter(c => c && c !== 'Test')),
    };
  }

  if (action === 'save_badge') {
    const input = payload.badge || {};
    const badge = cleanBadge(input, measuresFrom(await rules()));
    const id = Number(input.id) || 0;
    if (!id) return { badge: (await study('custom_badges', { method: 'POST', body: { ...badge, created_by: me } }))[0] };
    const [row] = await study(`custom_badges?id=eq.${id}&select=audience,kind`);
    if (!row) throw new Refused('That badge no longer exists. Reload the page.');
    if (row.audience !== badge.audience || row.kind !== badge.kind) throw new Refused('A badge cannot change its kind. Make a new one.');
    return { badge: (await study(`custom_badges?id=eq.${id}`, { method: 'PATCH', body: { ...badge, ...stamp() } }))[0] };
  }

  if (action === 'save_crown') {
    const input = payload.crown || {};
    const crown = cleanCrown(input);
    const id = Number(input.id) || 0;
    const rows = id
      ? await study(`crowns?id=eq.${id}&audience=eq.${crown.audience}`, { method: 'PATCH', body: { ...crown, ...stamp() } })
      : await study('crowns', { method: 'POST', body: { ...crown, ...stamp() } });
    if (!rows?.length) throw new Refused('That crown no longer exists. Reload the page.');
    return { crown: rows[0] };
  }

  if (action === 'find_students') {
    const q = one(payload.q, 60).replace(/[(),*"\\]/g, '');
    if (q.length < 2) return { students: [] };
    const rows = await study(`students_data?or=(student_name.ilike.*${enc(q)}*,student_id.ilike.*${enc(q)}*)&select=student_id,student_name,class,section,roll&order=student_name.asc&limit=20`);
    return { students: rows.map(s => ({ id: String(s.student_id), name: s.student_name || String(s.student_id), about: [s.class, s.section, s.roll].filter(Boolean).join('-') })) };
  }

  if (action === 'award_badge') {
    const [badge] = await study(`custom_badges?id=eq.${Number(payload.badge_id) || 0}&select=id,audience,kind,active`);
    if (!badge || badge.kind !== 'award' || !badge.active) throw new Refused('Choose a hand-given badge that is switched on.');
    const user = one(payload.user_id, 60);
    const found = badge.audience === 'teacher'
      ? await sb(`app_users?user_id=eq.${enc(user)}&select=user_id`)
      : await study(`students_data?student_id=eq.${enc(user)}&select=student_id`);
    if (!user || !found.length) throw new Refused('Choose who gets the badge.');
    await study('badge_awards', { method: 'POST', body: { badge_id: badge.id, user_id: user, reason: one(payload.reason, 160), awarded_by: me, awarded_by_name: await staffName(me) } });
    return {};
  }

  if (action === 'remove_award') {
    await study(`badge_awards?id=eq.${Number(payload.id) || 0}&removed_at=is.null`, { method: 'PATCH', body: { removed_at: new Date().toISOString(), removed_by: me } });
    return {};
  }

  // set_reviewer: the classes one teacher reviews in one role (empty = none).
  const role = REVIEW_ROLES.includes(payload.role) ? payload.role : null;
  const teacher = one(payload.teacher_id, 60);
  if (!role || !teacher) throw new Refused('Choose the teacher and what they review.');
  if (!(await sb(`app_users?user_id=eq.${enc(teacher)}&select=user_id`)).length) throw new Refused('That teacher was not found.');
  const classes = [...new Set((Array.isArray(payload.classes) ? payload.classes : []).map(c => one(c, 60)).filter(Boolean))].slice(0, 40);
  await study(`reviewers?role=eq.${role}&teacher_id=eq.${enc(teacher)}`, { method: 'DELETE' });
  if (classes.length) await study('reviewers', { method: 'POST', body: classes.map(class_name => ({ role, teacher_id: teacher, class_name, created_by: me })) });
  return { reviewers: await study('reviewers?select=role,teacher_id,class_name&order=teacher_id.asc,role.asc') };
}
