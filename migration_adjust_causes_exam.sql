-- Causes of adjustment, working days from the calendar, postponed periods, duty bonus and the exam routine tables.
-- Run as supabase_admin (the class XP functions and views belong to it). Safe to run again. Nothing is deleted.
--
--  1. Vacations: each "... Vacation Starts" calendar row gets end_date = the matching "... Vacation Ends" day (same sections).
--  2. teacher_staff.is_working_day(section, date): not Friday/Saturday, not a holiday of that section (the section tag is read),
--     not inside a vacation. A make-up day (working_day_overrides) turns an off day into a working day that follows another weekday's routine.
--  3. routine_absences: why a teacher is adjusted (leave, early_leave, short_leave, duty_campus, duty_outside), the duty text,
--     the periods and an optional time range. routine_adjustments.absence_id links each covered period to it.
--  4. Policy (settings row adjust_policy, edited on the Admin XP settings page): per cause whether the teacher keeps his class XP,
--     whether the duty bonus is once per duty or per period, whether classes pause on exam days.
--  5. XP: leave / early / short leave: no class XP for the periods of the absence. Duties: class XP kept and t_duty_bonus (10).
--     Postponed periods: no class XP for anybody. The covering teacher keeps t_adjust_taught / t_adjust_not_taught.
--  6. Tables for postponed periods and the exam routine (papers + invigilation roster).
begin;

-- 1. vacation ranges
update teacher_staff.calendar_events s
   set end_date = (select min(e.event_date) from teacher_staff.calendar_events e
                    where e.title ilike '%vacation ends' and e.event_date >= s.event_date and e.audience = s.audience)
 where s.title ilike '%vacation starts' and s.end_date is null and s.created_by = 'pdf-calendar-2026-27';

-- 3 + 6. tables
create table if not exists teacher_staff.routine_absences (
  id           bigint generated always as identity primary key,
  day_id       bigint not null references teacher_staff.routine_adjustment_days(id) on delete cascade,
  teacher_shortname text not null,
  cause        text not null check (cause in ('leave', 'early_leave', 'short_leave', 'duty_campus', 'duty_outside')),
  description  text,
  periods      text[] not null default '{}',
  time_from    text,
  time_to      text,
  source       text not null default 'manual' check (source in ('manual', 'exam')),
  created_by   text,
  created_at   timestamptz not null default now()
);
create unique index if not exists routine_absences_day_teacher_cause_idx on teacher_staff.routine_absences (day_id, lower(teacher_shortname), cause);
alter table teacher_staff.routine_adjustments add column if not exists absence_id bigint references teacher_staff.routine_absences(id) on delete set null;

create table if not exists teacher_staff.postponed_periods (
  id           bigint generated always as identity primary key,
  section      text not null check (section in ('school', 'college', 'honours')),
  class_date   date not null,
  period_label text not null,
  class_name   text,
  reason       text,
  created_by   text,
  created_at   timestamptz not null default now()
);
create unique index if not exists postponed_periods_uidx on teacher_staff.postponed_periods (section, class_date, period_label, coalesce(class_name, ''));

create table if not exists teacher_staff.working_day_overrides (
  section    text not null check (section in ('school', 'college', 'honours')),
  work_date  date not null,
  follow_dow smallint check (follow_dow between 0 and 6),
  note       text,
  created_by text,
  primary key (section, work_date)
);

create table if not exists teacher_staff.exam_routine_sets (
  id           bigint generated always as identity primary key,
  section      text not null check (section in ('school', 'college', 'honours')),
  name         text not null,
  active       boolean not null default true,
  published_by text,
  published_at timestamptz not null default now()
);
create table if not exists teacher_staff.exam_routine_papers (
  id         bigint generated always as identity primary key,
  set_id     bigint not null references teacher_staff.exam_routine_sets(id) on delete cascade,
  class_name text not null,
  exam_date  date not null,
  periods    text[] not null default '{}',
  time_text  text,
  subject    text,
  room       text,
  note       text
);
create index if not exists exam_routine_papers_date_idx on teacher_staff.exam_routine_papers (exam_date, class_name);
create table if not exists teacher_staff.exam_invigilation (
  id         bigint generated always as identity primary key,
  set_id     bigint not null references teacher_staff.exam_routine_sets(id) on delete cascade,
  exam_date  date not null,
  periods    text[] not null default '{}',
  time_text  text,
  room       text,
  class_name text,
  teacher_shortname text not null,
  note       text
);
create index if not exists exam_invigilation_date_idx on teacher_staff.exam_invigilation (exam_date);

alter table teacher_staff.routine_absences enable row level security;
alter table teacher_staff.postponed_periods enable row level security;
alter table teacher_staff.working_day_overrides enable row level security;
alter table teacher_staff.exam_routine_sets enable row level security;
alter table teacher_staff.exam_routine_papers enable row level security;
alter table teacher_staff.exam_invigilation enable row level security;
revoke all on teacher_staff.routine_absences, teacher_staff.postponed_periods, teacher_staff.working_day_overrides,
              teacher_staff.exam_routine_sets, teacher_staff.exam_routine_papers, teacher_staff.exam_invigilation from public, anon, authenticated;
grant select, insert, update, delete on teacher_staff.routine_absences, teacher_staff.postponed_periods, teacher_staff.working_day_overrides,
              teacher_staff.exam_routine_sets, teacher_staff.exam_routine_papers, teacher_staff.exam_invigilation to service_role;

-- 4. policy + rule
insert into teacher_staff.system_settings (key, value)
values ('adjust_policy', '{"causes":{"leave":{"keep_xp":false},"early_leave":{"keep_xp":false},"short_leave":{"keep_xp":false},"duty_campus":{"keep_xp":true,"bonus":true},"duty_outside":{"keep_xp":true,"bonus":true}},"duty_bonus_mode":"once","pause_on_exam":true}'::jsonb)
on conflict (key) do nothing;

insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort)
select 't_duty_bonus', 'teacher', 'Bonus for an extra duty (in campus or outside) that took the teacher from his classes', 10, null, true, 73
where not exists (select 1 from student.xp_rules r where r.key = 't_duty_bonus');

create or replace function teacher_staff.adjust_policy() returns jsonb language sql stable as $$
  select coalesce((select value from teacher_staff.system_settings where key = 'adjust_policy'), '{}'::jsonb)
$$;
create or replace function teacher_staff.cause_keeps_xp(c text) returns boolean language sql stable as $$
  select coalesce((teacher_staff.adjust_policy() -> 'causes' -> c ->> 'keep_xp')::boolean, c in ('duty_campus', 'duty_outside'))
$$;
create or replace function teacher_staff.cause_bonus(c text) returns boolean language sql stable as $$
  select coalesce((teacher_staff.adjust_policy() -> 'causes' -> c ->> 'bonus')::boolean, c in ('duty_campus', 'duty_outside'))
$$;
create or replace function teacher_staff.pause_on_exam() returns boolean language sql stable as $$
  select coalesce((teacher_staff.adjust_policy() ->> 'pause_on_exam')::boolean, true)
$$;

-- 2. working days
create or replace function teacher_staff.day_off_reason(sec text, d date) returns text language sql stable as $$
  select case
    when exists (select 1 from teacher_staff.working_day_overrides o where o.section = sec and o.work_date = d) then null
    when extract(dow from d) in (5, 6) then 'Weekly holiday'
    else (select e.title from teacher_staff.calendar_events e
           where e.event_type = 'holiday' and not e.is_observance
             and (e.audience -> 'sections' is null or e.audience -> 'sections' ? sec)
             and d between e.event_date and coalesce(e.end_date, e.event_date)
           order by e.event_date desc limit 1)
  end
$$;
create or replace function teacher_staff.is_working_day(sec text, d date) returns boolean language sql stable as $$
  select teacher_staff.day_off_reason(sec, d) is null
$$;

-- The regular classes of the routine between two dates, one row per teacher per class.
create or replace function teacher_staff.regular_class_rows(d1 date, d2 date)
returns table (user_id text, class_date date, section text, class_name text, period_label text, subject text)
language sql stable as $$
  with secs as (select distinct section from teacher_staff.routine_slots),
  work as (
    select g.d::date as d, sc.section,
           coalesce((select o.follow_dow from teacher_staff.working_day_overrides o where o.section = sc.section and o.work_date = g.d::date),
                    extract(dow from g.d)::int) as dow
      from generate_series(d1::timestamp, d2::timestamp, interval '1 day') g(d)
     cross join secs sc
     where d1 is not null and d2 is not null and d2 >= d1
       and teacher_staff.is_working_day(sc.section, g.d::date)
  )
  select u.tid, w.d, s.section, s.class_name, s.period_label, s.subject
    from work w
    join teacher_staff.routine_slots s on s.section = w.section and s.day_of_week = w.dow
   cross join lateral unnest(s.teacher_ids) with ordinality u(tid, n)
   where teacher_staff.rot_active(s.subject, u.n::int, cardinality(s.teacher_ids), w.d)
     and not exists (select 1 from teacher_staff.postponed_periods p
                      where p.section = s.section and p.class_date = w.d and p.period_label = s.period_label
                        and (p.class_name is null or p.class_name = s.class_name))
     and not (teacher_staff.pause_on_exam() and exists (
               select 1 from teacher_staff.exam_routine_papers xp
                 join teacher_staff.exam_routine_sets st on st.id = xp.set_id and st.active and st.section = s.section
                where xp.exam_date = w.d and (xp.class_name = s.class_name or s.class_name like xp.class_name || '-%')
                  and (cardinality(xp.periods) = 0 or s.period_label = any (xp.periods))))
     -- a period covered without a recorded cause counts as a leave
     and not exists (select 1 from teacher_staff.routine_adjustments a
                       join teacher_staff.routine_adjustment_days ad on ad.id = a.day_id
                       join teacher_staff.users_profile up on lower(trim(up.shortname)) = lower(trim(a.absent_teacher_shortname))
                      where ad.adjustment_date = w.d and ad.section = s.section
                        and a.period_label = s.period_label and up.teacher_id = u.tid and a.absence_id is null)
     -- the periods of a leave / early leave / short leave
     and not exists (select 1 from teacher_staff.routine_absences ab
                       join teacher_staff.routine_adjustment_days ad on ad.id = ab.day_id
                       join teacher_staff.users_profile up on lower(trim(up.shortname)) = lower(trim(ab.teacher_shortname))
                      where ad.adjustment_date = w.d and ad.section = s.section
                        and s.period_label = any (ab.periods) and up.teacher_id = u.tid
                        and not teacher_staff.cause_keeps_xp(ab.cause))
$$;
revoke all on function teacher_staff.regular_class_rows(date, date) from public, anon, authenticated;
grant execute on function teacher_staff.regular_class_rows(date, date) to service_role;
revoke all on function teacher_staff.adjust_policy(), teacher_staff.cause_keeps_xp(text), teacher_staff.cause_bonus(text), teacher_staff.pause_on_exam(),
                       teacher_staff.day_off_reason(text, date), teacher_staff.is_working_day(text, date) from public, anon, authenticated;
grant execute on function teacher_staff.adjust_policy(), teacher_staff.cause_keeps_xp(text), teacher_staff.cause_bonus(text), teacher_staff.pause_on_exam(),
                          teacher_staff.day_off_reason(text, date), teacher_staff.is_working_day(text, date) to service_role;

-- Adjusted classes: a postponed period gives nobody XP.
create or replace view teacher_staff.xp_adjust_taught as
  select up.teacher_id as user_id,
         (case when m.id is not null then 't_adjust_taught' else 't_adjust_not_taught' end)::text as kind,
         ru.xp::numeric as xp,
         ((ad.adjustment_date + time '15:00') at time zone 'Asia/Dhaka') as at,
         ('a:' || a.id)::text as ref
    from teacher_staff.class_xp_config c
    join teacher_staff.routine_adjustment_days ad on ad.adjustment_date >= c.start_date and ad.adjustment_date <= (now() at time zone 'Asia/Dhaka')::date
    join teacher_staff.routine_adjustments a on a.day_id = ad.id
    join teacher_staff.users_profile up on lower(trim(up.shortname)) = lower(trim(a.substitute_teacher_shortname))
    left join lateral (select mm.id from teacher_staff.lesson_taught_marks mm
                        where mm.marked_by = up.teacher_id and mm.class_date = ad.adjustment_date and mm.period_label = a.period_label limit 1) m on true
    join student.xp_rules ru on ru.audience = 'teacher' and ru.active
         and ru.key = (case when m.id is not null then 't_adjust_taught' else 't_adjust_not_taught' end)
   where c.id = 1 and c.start_date is not null
     and not exists (select 1 from teacher_staff.postponed_periods p
                      where p.section = ad.section and p.class_date = ad.adjustment_date and p.period_label = a.period_label
                        and (p.class_name is null or p.class_name = a.original_class_name));

-- The duty bonus: once per duty, or once per period of the duty (policy duty_bonus_mode).
create or replace view teacher_staff.xp_duty_bonus as
  select up.teacher_id as user_id, 't_duty_bonus'::text as kind, ru.xp::numeric as xp,
         ((ad.adjustment_date + time '15:00') at time zone 'Asia/Dhaka') as at,
         ('d:' || ab.id || coalesce(':' || per.p, ''))::text as ref
    from teacher_staff.class_xp_config c
    join teacher_staff.routine_adjustment_days ad on ad.adjustment_date >= c.start_date and ad.adjustment_date <= (now() at time zone 'Asia/Dhaka')::date
    join teacher_staff.routine_absences ab on ab.day_id = ad.id and teacher_staff.cause_bonus(ab.cause)
    join teacher_staff.users_profile up on lower(trim(up.shortname)) = lower(trim(ab.teacher_shortname))
    cross join lateral unnest(case when coalesce(teacher_staff.adjust_policy() ->> 'duty_bonus_mode', 'once') = 'period' and cardinality(ab.periods) > 0
                                   then ab.periods else array[null::text] end) per(p)
    join student.xp_rules ru on ru.key = 't_duty_bonus' and ru.audience = 'teacher' and ru.active
   where c.id = 1 and c.start_date is not null;

revoke all on teacher_staff.xp_adjust_taught, teacher_staff.xp_duty_bonus from public, anon, authenticated;
grant select on teacher_staff.xp_adjust_taught, teacher_staff.xp_duty_bonus to service_role;

create or replace view teacher_staff.xp_entries as
 select user_id, kind, xp, at, ref from teacher_staff.xp_entries_base
 union all
 select r.created_by as user_id, 't_challenge'::text as kind, ru.xp, c.decided_at as at, c.id::text as ref
   from student.challenges c
   join student.challenge_rounds r on r.id = c.round_id
   join student.xp_rules ru on ru.key = 't_challenge'::text and ru.audience = 'teacher'::text and ru.active
   join teacher_staff.app_users u on u.user_id = r.created_by
  where c.status = 'done'::text and c.decided_at is not null
 union all
 select f.user_id, f.kind, f.xp, f.at, f.ref
   from teacher_staff.xp_feed f
   join teacher_staff.app_users u on u.user_id = f.user_id
 union all
 select a.user_id, a.kind, a.xp, a.at, a.ref
   from teacher_staff.xp_adjust_taught a
   join teacher_staff.app_users u on u.user_id = a.user_id
 union all
 select g.user_id, g.kind, g.xp, g.at, g.ref
   from teacher_staff.xp_regular_class g
   join teacher_staff.app_users u on u.user_id = g.user_id
 union all
 select b.user_id, b.kind, b.xp, b.at, b.ref
   from teacher_staff.xp_duty_bonus b
   join teacher_staff.app_users u on u.user_id = b.user_id;

commit;
notify pgrst, 'reload schema';
