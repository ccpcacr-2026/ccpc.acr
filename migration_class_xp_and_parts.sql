-- Class XP (regular classes + adjusted classes) and "add next lesson partly". Run as supabase_admin: the tables and XP views belong to it.
--
--  1. lesson_schedule_items.portion  - 'start' = the first part of a lesson taught early in another class, 'rest' = the lesson finished in its own class.
--  2. XP rules (all editable on the XP settings page):
--       t_adjust_taught      25  teacher was adjusted into a class and marked the lesson as taught
--       t_adjust_not_taught  20  teacher was adjusted into a class, lesson not marked as taught
--       t_regular_class      12  every regular class of the routine, per class, per teacher
--     A rejected "taught" mark does not take XP away: the 25 stays.
--  3. Counting starts only when the Admin starts it (teacher_staff.class_xp_config.start_date, set from the XP settings page).
--     Nothing is counted before that date. Days before today are counted once the day is over.
--  4. Regular classes follow the routine of the day. Before the routine is published again the days so far are frozen into
--     teacher_staff.regular_class_log (teacher_staff.regular_class_freeze), so a new routine never changes old XP.
--     Not counted: institution holidays, and a period where the teacher was absent and somebody was adjusted in.
-- Nothing is deleted. The old xp_adjust_taught view is replaced (it had no rows yet).
begin;

alter table teacher_staff.lesson_schedule_items add column if not exists portion text;
alter table teacher_staff.lesson_schedule_items drop constraint if exists lesson_schedule_items_portion_check;
alter table teacher_staff.lesson_schedule_items add constraint lesson_schedule_items_portion_check check (portion is null or portion in ('start', 'rest'));

update student.xp_rules set xp = 25, label = 'Taught an adjusted class and marked the lesson as taught' where key = 't_adjust_taught' and xp = 15;
insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort)
select 't_adjust_not_taught', 'teacher', 'Covered an adjusted class (lesson not marked as taught)', 20, null, true, 71
where not exists (select 1 from student.xp_rules r where r.key = 't_adjust_not_taught');
insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort)
select 't_regular_class', 'teacher', 'Took a regular class of the routine (per class)', 12, null, true, 72
where not exists (select 1 from student.xp_rules r where r.key = 't_regular_class');

create table if not exists teacher_staff.class_xp_config (
  id             smallint primary key default 1 check (id = 1),
  start_date     date,
  frozen_through date,
  set_by         text,
  set_at         timestamptz not null default now()
);
insert into teacher_staff.class_xp_config (id) values (1) on conflict (id) do nothing;

create table if not exists teacher_staff.regular_class_log (
  id           bigint generated always as identity primary key,
  user_id      text not null,
  class_date   date not null,
  section      text not null default 'school',
  class_name   text not null,
  period_label text not null,
  subject      text,
  unique (user_id, class_date, section, class_name, period_label)
);

alter table teacher_staff.class_xp_config enable row level security;
alter table teacher_staff.regular_class_log enable row level security;
revoke all on teacher_staff.class_xp_config, teacher_staff.regular_class_log from public, anon, authenticated;
grant select, insert, update, delete on teacher_staff.class_xp_config, teacher_staff.regular_class_log to service_role;

-- The regular classes of the routine between two dates, one row per teacher per class.
create or replace function teacher_staff.regular_class_rows(d1 date, d2 date)
returns table (user_id text, class_date date, section text, class_name text, period_label text, subject text)
language sql stable as $$
  select u.tid, g.d::date, s.section, s.class_name, s.period_label, s.subject
    from generate_series(d1::timestamp, d2::timestamp, interval '1 day') g(d)
    join teacher_staff.routine_slots s on s.day_of_week = extract(dow from g.d)::int
   cross join lateral unnest(s.teacher_ids) u(tid)
   where d1 is not null and d2 is not null and d2 >= d1
     and not exists (select 1 from teacher_staff.calendar_events e
                      where e.event_type = 'holiday' and not e.is_observance and coalesce(e.audience->>'mode', 'all') = 'all'
                        and g.d::date between e.event_date and coalesce(e.end_date, e.event_date))
     and not exists (select 1 from teacher_staff.routine_adjustments a
                       join teacher_staff.routine_adjustment_days ad on ad.id = a.day_id
                       join teacher_staff.users_profile up on lower(trim(up.shortname)) = lower(trim(a.absent_teacher_shortname))
                      where ad.adjustment_date = g.d::date and ad.section = s.section
                        and a.period_label = s.period_label and up.teacher_id = u.tid)
$$;

-- Freeze the days counted so far (up to `upto`, never today or later) so a new routine cannot change them.
create or replace function teacher_staff.regular_class_freeze(upto date default null)
returns integer language plpgsql as $$
declare c record; n integer := 0; last_day date := (now() at time zone 'Asia/Dhaka')::date - 1; from_day date;
begin
  select * into c from teacher_staff.class_xp_config where id = 1;
  if c.start_date is null then return 0; end if;
  upto := least(coalesce(upto, last_day), last_day);
  from_day := coalesce(c.frozen_through, c.start_date - 1) + 1;
  if upto < from_day then return 0; end if;
  insert into teacher_staff.regular_class_log (user_id, class_date, section, class_name, period_label, subject)
    select r.user_id, r.class_date, r.section, r.class_name, r.period_label, r.subject from teacher_staff.regular_class_rows(from_day, upto) r
    on conflict do nothing;
  get diagnostics n = row_count;
  update teacher_staff.class_xp_config set frozen_through = upto where id = 1;
  return n;
end $$;
revoke all on function teacher_staff.regular_class_rows(date, date), teacher_staff.regular_class_freeze(date) from public, anon, authenticated;
grant execute on function teacher_staff.regular_class_rows(date, date), teacher_staff.regular_class_freeze(date) to service_role;

create or replace view teacher_staff.xp_regular_class as
  select l.user_id, 't_regular_class'::text as kind, ru.xp::numeric as xp,
         ((l.class_date + time '15:00') at time zone 'Asia/Dhaka') as at,
         ('c:' || l.id)::text as ref
    from teacher_staff.regular_class_log l
    join teacher_staff.class_xp_config c on c.id = 1 and c.start_date is not null and l.class_date >= c.start_date
    join student.xp_rules ru on ru.key = 't_regular_class' and ru.audience = 'teacher' and ru.active
  union all
  select r.user_id, 't_regular_class'::text, ru.xp::numeric,
         ((r.class_date + time '15:00') at time zone 'Asia/Dhaka'),
         ('c:' || r.class_date || '|' || r.section || '|' || r.class_name || '|' || r.period_label || '|' || r.user_id)::text
    from teacher_staff.class_xp_config c
   cross join lateral teacher_staff.regular_class_rows(coalesce(c.frozen_through, c.start_date - 1) + 1, (now() at time zone 'Asia/Dhaka')::date - 1) r
    join student.xp_rules ru on ru.key = 't_regular_class' and ru.audience = 'teacher' and ru.active
   where c.id = 1 and c.start_date is not null;

-- Adjusted classes: 25 when the teacher marked the lesson as taught (even if it was rejected later), otherwise 20.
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
   where c.id = 1 and c.start_date is not null;

revoke all on teacher_staff.xp_regular_class, teacher_staff.xp_adjust_taught from public, anon, authenticated;
grant select on teacher_staff.xp_regular_class, teacher_staff.xp_adjust_taught to service_role;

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
   join teacher_staff.app_users u on u.user_id = g.user_id;

commit;
notify pgrst, 'reload schema';
