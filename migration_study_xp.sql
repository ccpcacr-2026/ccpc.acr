-- XP: one jar for every student and every teacher.
--
--   student.xp_rules        every point value and daily limit. Change a value here and
--                           totals follow; no code release needed.
--   student.xp_ledger       student XP that is not worked out from quiz attempts
--   student.xp_entries      view: all student XP (quiz XP = best try per quiz)
--   teacher_staff.xp_activity  minutes a teacher was actively using the portal
--   teacher_staff.xp_entries   view: teacher XP worked out from their real records
--
-- Used by ccpc-teachers (/api/xp) and ccpc-students (/api/study).
-- Additive and idempotent: safe to run more than once.
-- Access: no policy, nothing for anon/authenticated; only service_role.

create table if not exists student.xp_rules (
  key       text primary key,
  audience  text    not null check (audience in ('student','teacher')),
  label     text    not null,
  xp        numeric not null,
  daily_cap numeric,                      -- null = no limit
  active    boolean not null default true,-- false = the feature is not built yet
  sort      int     not null default 0
);

insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort) values
  ('exam_mark',             'student', 'Each quiz mark you earn',                  10, null, true,  1),
  ('exam_negative',         'student', 'Each negative mark you lose',              -5, null, true,  2),
  ('card_approved',         'student', 'Your flashcard is approved',               10, null, false, 3),
  ('question_approved',     'student', 'Your question is approved',                10, null, false, 4),
  ('material_approved',     'student', 'Your study material is approved',          10, null, false, 5),
  ('card_viewed',           'student', 'Study a new flashcard for 5 seconds',       2,  100, false, 6),
  ('card_studied_by_other', 'student', 'A classmate studies your card',             1, null, false, 7),
  ('study_minute',          'student', 'Each minute of active reading or watching', 2,  120, false, 8),
  ('daily_first',           'student', 'First study of the day',                    5,    5, false, 9),
  ('streak_7',              'student', 'Seven days in a row',                      30, null, false, 10),
  ('t_lesson',      'teacher', 'Create a lesson plan',                              10,   50, true,  1),
  ('t_quiz',        'teacher', 'Publish a quiz that students take',                 20, null, true,  2),
  ('t_question',    'teacher', 'Add a question to the bank',                         2,   40, true,  3),
  ('t_active',      'teacher', 'Every 5 minutes active in the portal',               1,   60, true,  4),
  ('t_marks',       'teacher', 'Enter a student''s exam marks',                      2,  100, true,  5),
  ('t_review',      'teacher', 'Review a student''s card or question',               5, null, false, 6),
  ('t_interaction', 'teacher', 'Diary note, reply or announcement for students',     3,   30, true,  7),
  ('t_report',      'teacher', 'Report a case or record attendance',                 5,   20, true,  8),
  ('t_material',    'teacher', 'Upload study material',                             10, null, false, 9),
  ('t_used',        'teacher', 'A student takes your quiz',                          1, null, true,  10)
on conflict (key) do nothing;

create table if not exists student.xp_ledger (
  id         bigserial primary key,
  student_id text        not null,
  kind       text        not null,
  xp         numeric     not null,
  ref        text        not null,        -- what earned it; one reward per (student, kind, ref)
  created_at timestamptz not null default now(),
  unique (student_id, kind, ref)
);
create index if not exists xp_ledger_student_idx on student.xp_ledger (student_id, created_at);
create index if not exists quiz_attempts_student_idx on student.quiz_attempts (student_id);

-- Marks behind a graded attempt, so XP can be worked out (and stays right after a rescore).
alter table student.quiz_attempts add column if not exists marks_earned numeric;
alter table student.quiz_attempts add column if not exists marks_lost   numeric;
alter table teacher_staff.qbank_questions add column if not exists contributed_by text;

create table if not exists teacher_staff.xp_activity (
  user_id   text        not null,
  day       date        not null,          -- Bangladesh date
  minutes   int         not null default 0,
  last_ping timestamptz not null default now(),
  primary key (user_id, day)
);

-- One minute per call, at most one every 55 seconds, whatever the browser sends.
create or replace function teacher_staff.xp_ping(p_user text) returns void
language sql set search_path = '' as $$
  insert into teacher_staff.xp_activity (user_id, day, minutes, last_ping)
  select p_user, (now() at time zone 'Asia/Dhaka')::date, 1, now()
  where exists (select 1 from teacher_staff.app_users u where u.user_id = p_user)
  on conflict (user_id, day) do update
    set minutes = least(teacher_staff.xp_activity.minutes + 1, 600), last_ping = now()
    where teacher_staff.xp_activity.last_ping <= now() - interval '55 seconds';
$$;

-- ── Student XP ───────────────────────────────────────────────────────────────

-- Quiz XP counts once the student may see the result. Only the best try counts:
-- a later try adds just what it beats the earlier best by.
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
select student_id, kind, xp, created_at as at, ref from student.xp_ledger;

create or replace function student.xp_summary(p_student text) returns jsonb
language sql stable set search_path = '' as $$
  with e as (select * from student.xp_entries where student_id = p_student),
  m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since)
  select jsonb_build_object(
    'total', (select greatest(coalesce(sum(xp), 0), 0) from e),
    'month', (select greatest(coalesce(sum(xp), 0), 0) from e, m where e.at >= m.since),
    'recent', (select coalesce(jsonb_agg(r order by r.at desc), '[]'::jsonb) from (
        select e.kind, e.xp, e.at, q.title
        from e left join student.quizzes q on e.kind = 'exam' and q.id::text = e.ref
        where e.xp <> 0 order by e.at desc limit 10) r),
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'xp', xp, 'daily_cap', daily_cap) order by sort), '[]'::jsonb)
              from student.xp_rules where audience = 'student' and active)
  );
$$;

-- Who a student is ranked against.
create or replace function student.xp_wing(p_class text) returns text
language sql immutable set search_path = '' as $$
  select case when p_class in ('Eleven','Twelve') then 'College' when p_class like 'BBA%' then 'BBA' else 'School' end;
$$;

create or replace function student.xp_pool(p_student text, p_scope text)
returns table (student_id text, student_name text, class text, section text, photo text)
language sql stable set search_path = '' as $$
  select s.student_id, s.student_name, s.class, s.section, s.photo
  from student.students_data s,
       (select class, section, session from student.students_data where student_id = p_student limit 1) me
  where case p_scope
          when 'section' then s.class = me.class and s.section is not distinct from me.section and s.session is not distinct from me.session
          when 'class'   then s.class = me.class and s.session is not distinct from me.session
          when 'wing'    then student.xp_wing(s.class) = student.xp_wing(me.class) and (s.class <> 'Test' or me.class = 'Test')
          else s.class <> 'Test' or me.class = 'Test'
        end;
$$;

-- Top 10 (only students who have XP) and always the caller's own place.
create or replace function student.xp_leaderboard(p_student text, p_scope text, p_month boolean) returns jsonb
language sql stable set search_path = '' as $$
  with m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since),
  tot as (
    select e.student_id, sum(e.xp) as xp from student.xp_entries e, m
    where not p_month or e.at >= m.since group by e.student_id
  ),
  ranked as (
    select p.*, greatest(coalesce(t.xp, 0), 0) as xp,
           rank() over (order by greatest(coalesce(t.xp, 0), 0) desc) as place
    from student.xp_pool(p_student, p_scope) p left join tot t on t.student_id = p.student_id
  )
  select jsonb_build_object(
    'size', (select count(*) from ranked),
    'me', (select jsonb_build_object('place', place, 'xp', xp) from ranked where student_id = p_student),
    'wing', (select student.xp_wing(class) from ranked where student_id = p_student),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('place', place, 'xp', xp, 'name', student_name, 'class', class, 'section', section,
                     'photo', case when place <= 3 then photo end, 'me', student_id = p_student) order by place, student_name), '[]'::jsonb)
            from (select * from ranked where xp > 0 order by place, student_name limit 10) t)
  );
$$;

-- Top 3 of each finished month (latest six).
create or replace function student.xp_winners(p_student text, p_scope text) returns jsonb
language sql stable set search_path = '' as $$
  with tot as (
    select to_char(date_trunc('month', e.at at time zone 'Asia/Dhaka'), 'YYYY-MM') as month, p.student_id, p.student_name, p.class, p.section, sum(e.xp) as xp
    from student.xp_entries e
    join student.xp_pool(p_student, p_scope) p on p.student_id = e.student_id
    where e.at < (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka')
    group by 1, 2, 3, 4, 5
  ),
  ranked as (select tot.*, rank() over (partition by month order by xp desc) as place from tot where xp > 0)
  select coalesce(jsonb_agg(jsonb_build_object('month', month, 'winners', winners) order by month desc), '[]'::jsonb)
  from (
    select month, jsonb_agg(jsonb_build_object('place', place, 'name', student_name, 'class', class, 'section', section, 'xp', xp) order by place, student_name) as winners
    from ranked where place <= 3 group by month order by month desc limit 6
  ) t;
$$;

-- ── Teacher XP ───────────────────────────────────────────────────────────────
-- Worked out from records that already exist, with each rule's daily limit.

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
  select teacher_id, 't_interaction', created_at, 'diary:' || id, 1 from teacher_staff.student_diary_entries where case_type is null
  union all
  select author_id, 't_interaction', created_at, 'reply:' || id, 1 from teacher_staff.diary_entry_replies
  union all
  select created_by, 't_interaction', created_at, 'announcement:' || id, 1 from public.announcements
  union all
  select posted_by, 't_interaction', created_at, 'club:' || id, 1 from teacher_staff.club_notices
  union all
  select teacher_id, 't_report', created_at, 'case:' || id, 1 from teacher_staff.student_diary_entries where case_type is not null
  union all
  select from_user_id, 't_report', created_at, 'referral:' || id, 1 from teacher_staff.diary_case_referrals
  union all
  select marked_by, 't_report', min(created_at), 'attendance:' || date, 1 from student.manual_attendance_overrides group by marked_by, date
  union all
  select q.created_by, 't_used', min(coalesce(a.submitted_at, a.started_at)), q.id || '|' || a.student_id, 1
  from student.quizzes q join student.quiz_attempts a on a.quiz_id = q.id and a.status <> 'in_progress'
  group by q.created_by, q.id, a.student_id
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

create or replace function teacher_staff.xp_summary(p_user text) returns jsonb
language sql stable set search_path = '' as $$
  with e as (select * from teacher_staff.xp_entries where user_id = p_user and xp > 0),
  m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since)
  select jsonb_build_object(
    'total', (select coalesce(sum(xp), 0) from e),
    'month', (select coalesce(sum(xp), 0) from e, m where e.at >= m.since),
    'today', (select coalesce(sum(xp), 0) from e where (e.at at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date),
    'by_kind', (select coalesce(jsonb_object_agg(kind, xp), '{}'::jsonb) from (select kind, sum(xp) as xp from e group by kind) k),
    'recent', (select coalesce(jsonb_agg(r order by r.day desc, r.kind), '[]'::jsonb) from (
        select (at at time zone 'Asia/Dhaka')::date as day, kind, sum(xp) as xp, count(*) as times
        from e group by 1, 2 order by 1 desc, 2 limit 20) r),
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'xp', xp, 'daily_cap', daily_cap) order by sort), '[]'::jsonb)
              from student.xp_rules where audience = 'teacher' and active)
  );
$$;

-- ── Access ───────────────────────────────────────────────────────────────────
alter table student.xp_rules          enable row level security;
alter table student.xp_ledger         enable row level security;
alter table teacher_staff.xp_activity enable row level security;
revoke all on student.xp_rules, student.xp_ledger, teacher_staff.xp_activity, student.xp_entries, teacher_staff.xp_entries from public, anon, authenticated;
grant  all on student.xp_rules, student.xp_ledger, teacher_staff.xp_activity to service_role;
grant  select on student.xp_entries, teacher_staff.xp_entries to service_role;
grant  usage, select on all sequences in schema student to service_role;
revoke all on function teacher_staff.xp_ping(text), teacher_staff.xp_summary(text), student.xp_summary(text), student.xp_wing(text),
  student.xp_pool(text, text), student.xp_leaderboard(text, text, boolean), student.xp_winners(text, text) from public, anon, authenticated;
grant execute on function teacher_staff.xp_ping(text), teacher_staff.xp_summary(text), student.xp_summary(text), student.xp_wing(text),
  student.xp_pool(text, text), student.xp_leaderboard(text, text, boolean), student.xp_winners(text, text) to service_role;

notify pgrst, 'reload schema';
