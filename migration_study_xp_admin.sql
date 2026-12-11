-- Teacher XP values chosen by the school, an admin screen for every rule, the
-- teacher leaderboard, and the Counselling diary type.
--
-- Run after migration_study_xp.sql, _cards, _streak and _materials. If one of
-- those is ever run again, run this one again after it. Values an admin has
-- saved from the XP Settings screen (edited_at is set) are never overwritten.
-- Additive: safe to run more than once.

begin;

alter table student.xp_rules add column if not exists edited_at timestamptz;
alter table student.xp_rules add column if not exists edited_by text;

-- Counselling joins the diary types (the allowed list only gets longer).
alter table teacher_staff.student_diary_entries drop constraint if exists student_diary_entries_entry_type_check;
alter table teacher_staff.student_diary_entries add constraint student_diary_entries_entry_type_check
  check (entry_type in ('discipline', 'compliment', 'wish', 'homework', 'counselling'));

-- Every teacher activity is 1 XP, counselling 5 and a lesson plan used by a
-- colleague 20, with no daily limit.
create temporary table _xp_teacher (key text primary key, label text, xp numeric, sort int) on commit drop;
insert into _xp_teacher values
  ('t_counselling', 'Counsel a student',                          5,  1),
  ('t_diary',       'Diary note (homework, compliment, wish)',    1,  2),
  ('t_discipline',  'Discipline report',                          1,  3),
  ('t_report',      'File or refer a committee case',             1,  4),
  ('t_attendance',  'Record attendance (per day)',                1,  5),
  ('t_interaction', 'Reply, announcement or club notice',         1,  6),
  ('t_forum',       'Forum post or reply',                        1,  7),
  ('t_lesson',      'Create a lesson plan',                       1,  8),
  ('t_plan_used',   'Another teacher uses your lesson plan',     20,  8),
  ('t_question',    'Add a question to the bank',                 1,  9),
  ('t_quiz',        'Publish a quiz that students take',          1, 10),
  ('t_material',    'Upload study material',                      1, 11),
  ('t_used',        'A student uses your quiz or material',       1, 12),
  ('t_review',      'Check a student''s card, question or material', 1, 13),
  ('t_marks',       'Enter a student''s exam mark',               1, 14),
  ('t_omr',         'Create an OMR exam',                         1, 15),
  ('t_form_review', 'Check a student group form',                 1, 16),
  ('t_evaluation',  'Committee evaluation',                       1, 17),
  ('t_active',      'Every 5 minutes active in the portal',       1, 18);

insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort)
select key, 'teacher', label, xp, null, true, sort from _xp_teacher
on conflict (key) do update
  set label = excluded.label, xp = excluded.xp, daily_cap = null, sort = excluded.sort
  where student.xp_rules.edited_at is null;

-- No daily ceiling on active minutes either (a day only has 1440).
create or replace function teacher_staff.xp_ping(p_user text) returns void
language sql set search_path = '' as $$
  insert into teacher_staff.xp_activity (user_id, day, minutes, last_ping)
  select p_user, (now() at time zone 'Asia/Dhaka')::date, 1, now()
  where exists (select 1 from teacher_staff.app_users where user_id = p_user)
  on conflict (user_id, day) do update
    set minutes = least(teacher_staff.xp_activity.minutes + 1, 1440), last_ping = now()
    where teacher_staff.xp_activity.last_ping <= now() - interval '55 seconds';
$$;

-- Everyone with a teaching role.
create or replace view teacher_staff.xp_teachers as
select u.user_id, coalesce(nullif(p.full_name, ''), u.user_id) as name,
       concat_ws(' · ', nullif(p.designation, ''), nullif(p.department, '')) as about,
       p.photo_url
from teacher_staff.app_users u
left join teacher_staff.users_profile p on p.teacher_id = u.user_id
where string_to_array(regexp_replace(btrim(coalesce(u.role, '')), '\s*,\s*', ',', 'g'), ',')
      && array['Teacher', 'Class Teacher', 'VP', 'Cord', 'Principal'];

-- Teacher XP, worked out from records that already exist.
create or replace view teacher_staff.xp_entries as
with raw as (
  -- Lesson plans written in the portal (not imported or copied), once per topic.
  select created_by as user_id, 't_lesson'::text as kind, min(created_at) as at,
         concat_ws('|', class_name, subject, topic) as ref, 1::numeric as units
  from teacher_staff.lesson_plans
  where coalesce(source, '') not ilike '%import%' and forked_from_id is null
  group by created_by, class_name, subject, topic
  union all
  select q.created_by, 't_quiz', min(coalesce(a.submitted_at, a.started_at)), q.id::text, 1
  from student.quizzes q join student.quiz_attempts a on a.quiz_id = q.id and a.status <> 'in_progress'
  where q.status <> 'draft' group by q.created_by, q.id
  union all
  select created_by, 't_question', created_at, id::text, 1
  from teacher_staff.qbank_questions
  where not archived and contributed_by is null and forked_from_id is null
    and (text <> '' or image is not null) and jsonb_array_length(options) >= 2 and jsonb_array_length(correct) >= 1
  union all
  select user_id, 't_active', (day + time '12:00') at time zone 'Asia/Dhaka', day::text, floor(minutes / 5.0)
  from teacher_staff.xp_activity
  union all
  select updated_by, 't_marks', min(updated_at), concat_ws('|', exam_id, subject_id, student_id), 1
  from exam.exam_marks where updated_by is not null group by updated_by, exam_id, subject_id, student_id
  union all
  select teacher_id,
         case when entry_type = 'counselling' then 't_counselling'
              when case_type = 'committee' then 't_report'
              when entry_type = 'discipline' then 't_discipline'
              else 't_diary' end,
         created_at, 'diary:' || id, 1
  from teacher_staff.student_diary_entries
  union all
  select author_id, 't_interaction', created_at, 'reply:' || id, 1 from teacher_staff.diary_entry_replies where author_role = 'teacher'
  union all
  select created_by, 't_interaction', created_at, 'announcement:' || id, 1 from public.announcements
  union all
  select posted_by, 't_interaction', created_at, 'club:' || id, 1 from teacher_staff.club_notices
  union all
  select author_id, 't_forum', created_at, 'post:' || id, 1 from teacher_staff.forum_posts where not coalesce(is_system, false)
  union all
  select author_id, 't_forum', created_at, 'forumreply:' || id, 1 from teacher_staff.forum_replies
  union all
  select created_by, 't_omr', created_at, id::text, 1 from student.omr_exam_batches
  union all
  select review_status_by, 't_form_review', review_status_at, id::text, 1
  from student.group_form_teams where review_status_by is not null and review_status_at is not null
  union all
  select evaluated_by_id, 't_evaluation', date, id::text, 1 from teacher_staff.committee_evaluations_new where date is not null
  union all
  select from_user_id, 't_report', created_at, 'referral:' || id, 1 from teacher_staff.diary_case_referrals
  union all
  select marked_by, 't_attendance', min(created_at), 'attendance:' || date, 1 from student.manual_attendance_overrides group by marked_by, date
  union all
  select q.created_by, 't_used', min(coalesce(a.submitted_at, a.started_at)), q.id || '|' || a.student_id, 1
  from student.quizzes q join student.quiz_attempts a on a.quiz_id = q.id and a.status <> 'in_progress'
  group by q.created_by, q.id, a.student_id
  union all
  -- Checking a student's flashcard or question, once per submission.
  select first_reviewed_by, 't_review', first_reviewed_at, id::text, 1
  from student.submissions where first_reviewed_by is not null
  union all
  -- A lesson plan another teacher printed or exported, copied, or built a quiz
  -- from. Once for each teacher and plan.
  select l.created_by, 't_plan_used', min(u.at), 'plan' || l.id || '|' || u.user_id, 1
  from (
    select f.data ->> 'lesson_plan_id' as plan_id, f.author_id as user_id, f.created_at as at
    from teacher_staff.forum_posts f where f.is_system and f.data ->> 'action' = 'exported'
    union all
    select c.forked_from_id::text, c.created_by, c.created_at from teacher_staff.lesson_plans c where c.forked_from_id is not null
    union all
    select x.plan_id, q.created_by, q.created_at
    from student.quizzes q cross join lateral jsonb_array_elements_text(q.lesson_plan_ids) as x(plan_id)
    where q.status <> 'draft'
  ) u
  join teacher_staff.lesson_plans l on l.id::text = u.plan_id
  join teacher_staff.xp_teachers t on t.user_id = u.user_id
  where u.user_id <> l.created_by
  group by l.created_by, l.id, u.user_id
  union all
  -- Study material a teacher added.
  select owner_id, 't_material', created_at, id::text, 1
  from student.materials where owner_type = 'teacher' and status = 'approved'
  union all
  -- Checking a student's material, once per item.
  select first_reviewed_by, 't_review', first_reviewed_at, 'm' || id, 1
  from student.materials where owner_type = 'student' and first_reviewed_by is not null
  union all
  -- A student spends a minute or more on a teacher's material.
  select m.owner_id, 't_used', p.first_at, 'm' || m.id || '|' || p.student_id, 1
  from student.study_progress p
  join student.materials m on p.item = 'm:' || m.id and m.owner_type = 'teacher'
  where p.seconds >= 60
), valued as (
  select r.user_id, r.kind, r.at, r.ref, r.units * ru.xp as xp, ru.daily_cap, (r.at at time zone 'Asia/Dhaka')::date as day
  from raw r
  join student.xp_rules ru on ru.key = r.kind and ru.audience = 'teacher' and ru.active
  join teacher_staff.app_users u on u.user_id = r.user_id
), running as (
  select valued.*, sum(xp) over (partition by user_id, kind, day order by at, ref) as run from valued
)
select user_id, kind,
       case when daily_cap is null then xp else greatest(0, least(xp, daily_cap - (run - xp))) end as xp,
       at, ref
from running;

-- ── The number in the top corner ─────────────────────────────────────────────
create or replace function teacher_staff.xp_total(p_user text) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(xp), 0) from teacher_staff.xp_entries where user_id = p_user;
$$;

create or replace function student.xp_total(p_student text) returns numeric
language sql stable set search_path = '' as $$
  select greatest(0, coalesce(sum(xp), 0)) from student.xp_entries where student_id = p_student;
$$;

-- ── Student totals now also say how much each way of earning has given ───────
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
    -- quiz XP is listed under the 'each mark you earn' rule
    'by_kind', (select coalesce(jsonb_object_agg(kind, xp), '{}'::jsonb) from (
        select case when kind = 'exam' then 'exam_mark' else kind end as kind, sum(xp) as xp from e group by 1) k),
    'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]'::jsonb) from (
        select e.kind, e.xp, e.at, q.title
        from e left join student.quizzes q on e.kind = 'exam' and q.id::text = e.ref
        where e.xp <> 0 order by e.at desc limit 10) r),
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'xp', xp, 'daily_cap', daily_cap) order by sort), '[]'::jsonb)
              from student.xp_rules where audience = 'student' and active)
  );
$$;

-- ── Teacher leaderboard ──────────────────────────────────────────────────────
-- Everyone with a teaching role. Non-teaching staff earn XP but are not ranked.
create or replace function teacher_staff.xp_leaderboard(p_user text, p_month boolean) returns jsonb
language sql stable set search_path = '' as $$
  with m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since),
  tot as (
    select e.user_id, sum(e.xp) as xp from teacher_staff.xp_entries e, m
    where not p_month or e.at >= m.since group by e.user_id
  ),
  ranked as (
    select t.user_id, t.name, t.about, t.photo_url, coalesce(tot.xp, 0) as xp,
           rank() over (order by coalesce(tot.xp, 0) desc) as place
    from teacher_staff.xp_teachers t left join tot on tot.user_id = t.user_id
  )
  select jsonb_build_object(
    'count', (select count(*) from ranked),
    'me', (select jsonb_build_object('place', place, 'xp', xp) from ranked where user_id = p_user),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('place', place, 'xp', xp, 'name', name, 'about', about,
                     'photo', case when place <= 3 then photo_url end, 'me', user_id = p_user) order by place, name), '[]'::jsonb)
            from (select * from ranked where xp > 0 order by place, name limit 20) t)
  );
$$;

-- The top three of each finished month, newest first.
create or replace function teacher_staff.xp_winners() returns jsonb
language sql stable set search_path = '' as $$
  with sums as (
    select to_char(date_trunc('month', e.at at time zone 'Asia/Dhaka'), 'YYYY-MM') as month, t.name, t.about, sum(e.xp) as xp
    from teacher_staff.xp_entries e join teacher_staff.xp_teachers t on t.user_id = e.user_id
    where e.at < (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka')
    group by 1, t.user_id, t.name, t.about having sum(e.xp) > 0
  ),
  ranked as (select *, rank() over (partition by month order by xp desc) as place from sums),
  months as (
    select month, jsonb_agg(jsonb_build_object('place', place, 'name', name, 'about', about, 'xp', xp) order by place, name) as winners
    from ranked where place <= 3 group by month order by month desc limit 6
  )
  select coalesce(jsonb_agg(jsonb_build_object('month', month, 'winners', winners) order by month desc), '[]'::jsonb) from months;
$$;

-- ── Access ───────────────────────────────────────────────────────────────────
revoke all on teacher_staff.xp_entries, teacher_staff.xp_teachers from public, anon, authenticated;
grant  select on teacher_staff.xp_entries, teacher_staff.xp_teachers to service_role;
revoke all on function teacher_staff.xp_ping(text), teacher_staff.xp_total(text), student.xp_total(text),
  teacher_staff.xp_leaderboard(text, boolean), teacher_staff.xp_winners() from public, anon, authenticated;
grant execute on function teacher_staff.xp_ping(text), teacher_staff.xp_total(text), student.xp_total(text),
  teacher_staff.xp_leaderboard(text, boolean), teacher_staff.xp_winners() to service_role;

notify pgrst, 'reload schema';

commit;
