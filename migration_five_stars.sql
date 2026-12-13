-- Badges now have five stars (were three), and every star a student wins pays Gyanix.
-- Run after migration_rewards.sql. Additive; safe to run again.
--
--   student.badge_goals     + goal4, goal5, name4, name5  (the six standard badges, students and teachers)
--   student.custom_badges   + goal4, goal5, name4, name5  (the school's own automatic badges)
--   student.badge_extra()   now returns five goals and five names for those badges
--   student.reward_settings + star_gyanix                 (Gyanix paid for star 1..5, one setting for all badges)
--   student.gyanix_grants   one row per star paid, so a star pays once and a later change to a goal never takes it back
--   student.gyanix()        balance = XP earned (since earn_from) + star rewards - what was spent
--   student.gyanix_sync()   writes the grants for stars a student holds; the app tells it which stars are held
--
-- Crown thresholds are not changed: a person keeps the crown they have. Admins can edit them in Study Zone Settings.
-- Stars already held pay their Gyanix the first time the student's balance is read after the shop is opened.

begin;

-- ── Standard badges ───────────────────────────────────────────────────────────
alter table student.badge_goals
  add column if not exists goal4 numeric, add column if not exists goal5 numeric,
  add column if not exists name4 text,    add column if not exists name5 text;

with five (audience, track, g4, g5, n4, n5) as (values
  ('teacher', 'xp',        5000,  10000, 'Star Mentor',      'Eternal Flame'),
  ('teacher', 'content',    250,    600, 'Library Builder',  'Wisdom Founder'),
  ('teacher', 'quizzes',    100,    250, 'Quiz Emperor',     'Quiz Immortal'),
  ('teacher', 'questions', 1500,   4000, 'Question Oracle',  'Question Legend'),
  ('teacher', 'students',  1500,   4000, 'School Icon',      'Pride of the School'),
  ('teacher', 'minutes',  10000,  30000, 'Time Lord',        'Eternal Keeper'),
  ('student', 'xp',       12000,  25000, 'Nova',             'Galaxy'),
  ('student', 'content',    120,    300, 'Grand Maker',      'Creation Legend'),
  ('student', 'quizzes',    150,    400, 'Warrior King',     'Arena Immortal'),
  ('student', 'questions',  120,    300, 'Mind Bender',      'Grand Sphinx'),
  ('student', 'students',   250,    600, 'Guardian',         'Heart of the Class'),
  ('student', 'minutes',   1500,   4000, 'Scholar',          'Grand Library'))
update student.badge_goals b
   set goal4 = f.g4, goal5 = f.g5, name4 = f.n4, name5 = f.n5
  from five f
 where b.audience = f.audience and b.track = f.track and b.goal4 is null and b.edited_at is null;

-- A measure an Admin has already edited: carry on from their third star.
update student.badge_goals
   set goal4 = round(goal3 * 2.5), goal5 = round(goal3 * 5), name4 = name3 || ' II', name5 = name3 || ' III'
 where goal4 is null;

alter table student.badge_goals alter column goal4 set not null, alter column goal5 set not null,
                                 alter column name4 set not null, alter column name5 set not null;

-- ── The school's own badges ───────────────────────────────────────────────────
alter table student.custom_badges
  add column if not exists goal4 int, add column if not exists goal5 int,
  add column if not exists name4 text, add column if not exists name5 text;

update student.custom_badges
   set goal4 = goal3 * 2, goal5 = goal3 * 4, name4 = name3 || ' II', name5 = name3 || ' III'
 where kind = 'auto' and goal4 is null;

alter table student.custom_badges drop constraint if exists custom_badges_check;
alter table student.custom_badges drop constraint if exists custom_badges_five_stars_check;
alter table student.custom_badges add constraint custom_badges_five_stars_check
  check (kind = 'award' or (measure is not null and goal1 >= 1 and goal2 > goal1 and goal3 > goal2 and goal4 > goal3 and goal5 > goal4
                            and name1 is not null and name2 is not null and name3 is not null and name4 is not null and name5 is not null));

create or replace function student.badge_extra(p_audience text, p_user text) returns jsonb
language sql stable set search_path = '' as $$
  with autos as (
    select * from student.custom_badges where audience = p_audience and kind = 'auto' and active
  ), counted as (
    select kind, count(*) as n from teacher_staff.xp_entries
    where p_audience = 'teacher' and user_id = p_user and kind in (select measure from autos) group by kind
    union all
    select kind, count(*) from student.xp_entries
    where p_audience = 'student' and student_id = p_user and kind in (select measure from autos) group by kind
  )
  select jsonb_build_object(
    'tracks', coalesce((select jsonb_agg(jsonb_build_object(
        'key', 'c' || b.id, 'title', b.title, 'unit', b.unit, 'icon', b.icon, 'value', coalesce(c.n, 0),
        'goals', jsonb_build_array(b.goal1, b.goal2, b.goal3, b.goal4, b.goal5),
        'names', jsonb_build_array(b.name1, b.name2, b.name3, b.name4, b.name5)) order by b.id)
      from autos b left join counted c on c.kind = b.measure), '[]'::jsonb),
    'crowns', coalesce((select jsonb_agg(jsonb_build_object('from', stars_needed, 'name', name, 'color', color) order by stars_needed, id)
      from student.crowns where audience = p_audience and active), '[]'::jsonb),
    'awards', coalesce((select jsonb_agg(jsonb_build_object(
        'id', w.id, 'title', b.title, 'icon', b.icon, 'reason', w.reason, 'by', w.awarded_by_name, 'at', w.awarded_at) order by w.awarded_at desc, w.id desc)
      from student.badge_awards w join student.custom_badges b on b.id = w.badge_id
      where w.removed_at is null and b.audience = p_audience and w.user_id = p_user), '[]'::jsonb)
  );
$$;
revoke all on function student.badge_extra(text, text) from public, anon, authenticated;
grant execute on function student.badge_extra(text, text) to service_role;

-- ── Gyanix for stars ──────────────────────────────────────────────────────────
alter table student.reward_settings add column if not exists star_gyanix jsonb not null default '[10,20,30,50,100]'::jsonb;

create table if not exists student.gyanix_grants (
  id         bigserial primary key,
  student_id text        not null,
  ref        text        not null,                         -- star:<badge key>:<star number>
  amount     int         not null check (amount >= 0),
  label      text        not null default '',
  created_at timestamptz not null default now(),
  unique (student_id, ref)
);
create index if not exists gyanix_grants_student_idx on student.gyanix_grants (student_id, created_at desc);
alter table student.gyanix_grants enable row level security;
revoke all on student.gyanix_grants from public, anon, authenticated;
grant  all on student.gyanix_grants to service_role;
grant  usage, select on all sequences in schema student to service_role;

create or replace function student.gyanix(p_student text) returns jsonb
language sql stable set search_path = '' as $$
  with e as (
    select greatest(coalesce(sum(x.xp), 0), 0)::bigint as earned
    from student.xp_entries x
    where x.student_id = p_student
      and x.at >= coalesce((select earn_from from student.reward_settings where id), '-infinity'::timestamptz)
  ), g as (
    select coalesce(sum(amount), 0)::bigint as stars from student.gyanix_grants where student_id = p_student
  ), s as (
    select coalesce(sum(price), 0)::bigint as spent
    from student.reward_orders where student_id = p_student and status in ('pending', 'fulfilled')
  )
  select jsonb_build_object('earned', e.earned, 'stars', g.stars, 'spent', s.spent,
                            'balance', greatest(e.earned + g.stars - s.spent, 0))
  from e, g, s;
$$;

-- p_stars: [{"ref":"star:quizzes:2","star":2,"label":"Quiz Warrior ★★"}, ...] for every star the student holds now.
-- Pays the ones not paid before, at the amount set for that star number. Returns what was just paid.
create or replace function student.gyanix_sync(p_student text, p_stars jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_rates jsonb;
  v_new   jsonb := '[]'::jsonb;
  r       record;
  v_amt   int;
  v_id    bigint;
  v_open  boolean;
begin
  perform pg_advisory_xact_lock(hashtext('gyanix:' || p_student));
  select star_gyanix, shop_open into v_rates, v_open from student.reward_settings where id;
  -- nothing is paid while the shop is closed, so the school can set the amounts first
  if not coalesce(v_open, false) then
    return jsonb_build_object('paid', '[]'::jsonb, 'balance', (student.gyanix(p_student) ->> 'balance')::bigint);
  end if;
  v_rates := coalesce(v_rates, '[10,20,30,50,100]'::jsonb);
  for r in select * from jsonb_to_recordset(coalesce(p_stars, '[]'::jsonb)) as x(ref text, star int, label text) loop
    continue when r.ref is null or r.star is null or r.star < 1 or r.ref !~ '^star:[A-Za-z0-9_]+:[1-9][0-9]*$';
    v_amt := coalesce((v_rates ->> (r.star - 1))::int, 0);
    insert into student.gyanix_grants (student_id, ref, amount, label)
    values (p_student, r.ref, v_amt, left(coalesce(r.label, ''), 120))
    on conflict (student_id, ref) do nothing
    returning id into v_id;
    if v_id is not null and v_amt > 0 then
      v_new := v_new || jsonb_build_array(jsonb_build_object('ref', r.ref, 'amount', v_amt, 'label', r.label));
    end if;
    v_id := null;
  end loop;
  return jsonb_build_object('paid', v_new, 'balance', (student.gyanix(p_student) ->> 'balance')::bigint);
end $$;
revoke all on function student.gyanix(text), student.gyanix_sync(text, jsonb) from public, anon, authenticated;
grant  execute on function student.gyanix(text), student.gyanix_sync(text, jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
