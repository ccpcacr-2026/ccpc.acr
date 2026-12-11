-- Study Zone Settings: the school's own badges and crowns, badges given by
-- hand, and class reviewers. Additive; safe to run again.
-- Run after migration_study_badges.sql.

begin;

-- ── Crowns, by the number of stars held ─────────────────────────────────────
create table if not exists student.crowns (
  id           bigint generated always as identity primary key,
  audience     text        not null check (audience in ('student', 'teacher')),
  name         text        not null,
  color        text        not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  stars_needed int         not null check (stars_needed between 1 and 999),
  active       boolean     not null default true,
  edited_at    timestamptz,
  edited_by    text
);
alter table student.crowns enable row level security;
revoke all on student.crowns from public, anon, authenticated;
grant  all on student.crowns to service_role;

insert into student.crowns (audience, name, color, stars_needed)
select a.audience, c.name, c.color, c.stars
from (values ('student'), ('teacher')) a(audience)
cross join (values ('Bronze Crown', '#d97b34', 1), ('Silver Crown', '#cbd5e1', 4), ('Gold Crown', '#facc15', 7),
                   ('Crystal Crown', '#22d3ee', 10), ('Champion Crown', '#fb3b64', 13), ('Legend Crown', '#c084fc', 16)) c(name, color, stars)
where not exists (select 1 from student.crowns x where x.audience = a.audience);

-- ── The school's own badges ─────────────────────────────────────────────────
-- 'auto': counts one kind of XP entry and gives up to three stars.
-- 'award': given to a person by an Admin; carries no stars.
create table if not exists student.custom_badges (
  id         bigint generated always as identity primary key,
  audience   text        not null check (audience in ('student', 'teacher')),
  kind       text        not null check (kind in ('auto', 'award')),
  title      text        not null,
  icon       text        not null default '🏅',
  about      text        not null default '',
  measure    text,
  unit       text        not null default '',
  goal1      int,
  goal2      int,
  goal3      int,
  name1      text,
  name2      text,
  name3      text,
  active     boolean     not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  edited_at  timestamptz,
  edited_by  text,
  check (kind = 'award' or (measure is not null and goal1 >= 1 and goal2 > goal1 and goal3 > goal2
                            and name1 is not null and name2 is not null and name3 is not null))
);
alter table student.custom_badges enable row level security;
revoke all on student.custom_badges from public, anon, authenticated;
grant  all on student.custom_badges to service_role;

create table if not exists student.badge_awards (
  id              bigint generated always as identity primary key,
  badge_id        bigint      not null references student.custom_badges(id),
  user_id         text        not null,
  reason          text        not null default '',
  awarded_by      text        not null,
  awarded_by_name text        not null default '',
  awarded_at      timestamptz not null default now(),
  removed_at      timestamptz,
  removed_by      text
);
create index if not exists badge_awards_user on student.badge_awards (user_id) where removed_at is null;
alter table student.badge_awards enable row level security;
revoke all on student.badge_awards from public, anon, authenticated;
grant  all on student.badge_awards to service_role;

-- ── Class reviewers ─────────────────────────────────────────────────────────
create table if not exists student.reviewers (
  id         bigint generated always as identity primary key,
  role       text        not null check (role in ('question', 'card', 'quiz')),
  teacher_id text        not null,
  class_name text        not null,
  created_by text,
  created_at timestamptz not null default now(),
  unique (role, teacher_id, class_name)
);
create index if not exists reviewers_teacher on student.reviewers (teacher_id);
alter table student.reviewers enable row level security;
revoke all on student.reviewers from public, anon, authenticated;
grant  all on student.reviewers to service_role;

-- ── What a person's badge screen adds to the six built-in measures ──────────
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
        'goals', jsonb_build_array(b.goal1, b.goal2, b.goal3), 'names', jsonb_build_array(b.name1, b.name2, b.name3)) order by b.id)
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

notify pgrst, 'reload schema';

commit;
