-- Study Zone step 5: daily streak. A study day is a day (Bangladesh time) on which
-- the student finished a quiz or studied a new flashcard. The monthly league is
-- the "This month" leaderboard and past winners from migration_study_xp.sql.
--
-- Run after migration_study_cards.sql. Additive and idempotent. Replaces the view
-- student.xp_entries and the function student.xp_summary, so if
-- migration_study_xp.sql is ever run again, run this one after it.

create or replace view student.study_days as
select student_id, (at at time zone 'Asia/Dhaka')::date as day, min(at) as at
from (
  select student_id, coalesce(submitted_at, started_at) as at from student.quiz_attempts where status <> 'in_progress'
  union all
  select student_id, studied_at from student.card_views where studied_at is not null
) x
group by 1, 2;

-- run = how many days in a row this day makes.
create or replace view student.study_streaks as
select student_id, day, at, row_number() over (partition by student_id, grp order by day)::int as run
from (
  select student_id, day, at, day - (row_number() over (partition by student_id order by day))::int as grp
  from student.study_days
) d;

create or replace view student.xp_entries as
with rate as (
  select coalesce(max(xp) filter (where key = 'exam_mark'), 0)     as earn,
         coalesce(max(xp) filter (where key = 'exam_negative'), 0) as lose
  from student.xp_rules
), a as (
  select qa.id, qa.student_id, qa.quiz_id, coalesce(qa.submitted_at, qa.started_at) as at,
         round(coalesce(qa.marks_earned, 0) * rate.earn + coalesce(qa.marks_lost, 0) * rate.lose) as xp
  from student.quiz_attempts qa
  join student.quizzes q on q.id = qa.quiz_id
  cross join rate
  where qa.status <> 'in_progress' and qa.marks_earned is not null and q.status <> 'draft'
    and case q.result_visibility
          when 'after_close' then q.status = 'closed' or q.archived or coalesce(q.closes_at <= now(), false)
          when 'manual' then coalesce(q.results_released, false)
          else true
        end
), b as (
  select a.*, max(xp) over (partition by student_id, quiz_id order by at, id
                            rows between unbounded preceding and 1 preceding) as prev
  from a
)
select student_id, 'exam'::text as kind,
       case when prev is null then xp else greatest(xp - prev, 0) end as xp, at, quiz_id::text as ref
from b
union all
select student_id, kind, xp, created_at as at, ref from student.xp_ledger
union all
-- First study of each day, and a bonus on every seventh day in a row.
select s.student_id, r.key, r.xp, s.at, s.day::text
from student.study_streaks s
join student.xp_rules r on r.active and (r.key = 'daily_first' or (r.key = 'streak_7' and s.run % 7 = 0));

create or replace function student.xp_summary(p_student text) returns jsonb
language sql stable set search_path = '' as $$
  with e as (select * from student.xp_entries where student_id = p_student),
  m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since)
  select jsonb_build_object(
    'total', (select greatest(coalesce(sum(xp), 0), 0) from e),
    -- days in a row, still alive if the last one was today or yesterday
    'streak', coalesce((select run from student.study_streaks where student_id = p_student
                        and day >= (now() at time zone 'Asia/Dhaka')::date - 1 order by day desc limit 1), 0),
    'studied_today', exists (select 1 from student.study_days where student_id = p_student
                             and day = (now() at time zone 'Asia/Dhaka')::date),
    'month', (select greatest(coalesce(sum(xp), 0), 0) from e, m where e.at >= m.since),
    'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]'::jsonb) from (
        select e.kind, e.xp, e.at, q.title
        from e left join student.quizzes q on e.kind = 'exam' and q.id::text = e.ref
        where e.xp <> 0 order by e.at desc limit 10) r),
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'xp', xp, 'daily_cap', daily_cap) order by sort), '[]'::jsonb)
              from student.xp_rules where audience = 'student' and active)
  );
$$;

update student.xp_rules set active = true where key in ('daily_first', 'streak_7') and not active;

revoke all on student.study_days, student.study_streaks from public, anon, authenticated;
grant select on student.study_days, student.study_streaks to service_role;

notify pgrst, 'reload schema';
