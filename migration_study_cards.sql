-- Study Zone step 3: students write a flashcard and a question, a teacher checks
-- them, classmates study the approved cards.
--
--   student.submissions   one flashcard + one question, with its review state
--   student.card_views    which cards a student has opened and studied
--
-- Run after migration_study_xp.sql. Additive and idempotent. This file replaces
-- the view teacher_staff.xp_entries (adds t_review), so if migration_study_xp.sql
-- is ever run again, run this one after it.

create table if not exists student.submissions (
  id                bigserial primary key,
  student_id        text        not null,
  student_name      text        not null default '',
  student_class     text        not null default '',   -- the author's own class and section
  student_section   text        not null default '',
  class_name        text        not null,              -- the class the card is for
  subject           text        not null,
  chapter           text        not null,
  topic             text        not null,
  teacher_id        text        not null,              -- the reviewer the student chose
  teacher_name      text        not null default '',
  card              jsonb       not null,              -- {front, front_image, back, back_image}
  question          jsonb       not null,              -- {text, options:[{id,text}], correct:[id], explanation}
  card_status       text        not null default 'pending' check (card_status in ('pending','approved','returned','rejected','removed')),
  question_status   text        not null default 'pending' check (question_status in ('pending','approved','returned','rejected')),
  note              text        not null default '',
  reviewed_by       text,
  reviewed_by_name  text        not null default '',
  reviewed_at       timestamptz,
  first_reviewed_by text,
  first_reviewed_at timestamptz,
  bank_question_id  bigint,
  submitted_at      timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists submissions_student_idx on student.submissions (student_id, created_at desc);
create index if not exists submissions_teacher_idx on student.submissions (teacher_id, submitted_at)
  where card_status = 'pending' or question_status = 'pending';
create index if not exists submissions_class_idx on student.submissions (class_name) where card_status = 'approved';

create table if not exists student.card_views (
  student_id text        not null,
  card_id    bigint      not null references student.submissions(id) on delete cascade,
  opened_at  timestamptz not null default now(),
  studied_at timestamptz,                         -- set once, after 5 seconds on the card
  primary key (student_id, card_id)
);

-- A card is on screen. Only approved cards of the student's own class.
create or replace function student.card_open(p_student text, p_card bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare v_studied timestamptz;
begin
  if not exists (
    select 1 from student.submissions s join student.students_data me on me.class = s.class_name
    where s.id = p_card and s.card_status = 'approved' and me.student_id = p_student) then
    return jsonb_build_object('ok', false);
  end if;
  insert into student.card_views as v (student_id, card_id) values (p_student, p_card)
  on conflict (student_id, card_id) do update set opened_at = now()
  returning v.studied_at into v_studied;
  return jsonb_build_object('ok', true, 'studied', v_studied is not null);
end $$;

-- The student stayed on it. The database clock decides: 5 seconds, and still the
-- last card they opened, so cards cannot be counted several at a time.
create or replace function student.card_done(p_student text, p_card bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_view   student.card_views%rowtype;
  v_author text;
  v_rule   student.xp_rules%rowtype;
  v_today  numeric;
  v_gain   numeric := 0;
  v_since  timestamptz := (date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka');
begin
  perform pg_advisory_xact_lock(hashtext('card:' || p_student));
  select * into v_view from student.card_views where student_id = p_student and card_id = p_card;
  if not found then return jsonb_build_object('studied', false, 'gained', 0); end if;
  if v_view.studied_at is not null then return jsonb_build_object('studied', true, 'gained', 0); end if;
  if v_view.opened_at > now() - interval '5 seconds'
     or exists (select 1 from student.card_views o where o.student_id = p_student and o.opened_at > v_view.opened_at) then
    return jsonb_build_object('studied', false, 'gained', 0);
  end if;
  select student_id into v_author from student.submissions where id = p_card and card_status = 'approved';
  if not found then return jsonb_build_object('studied', false, 'gained', 0); end if;

  if v_author <> p_student then
    -- the author's point for this classmate, once per card
    insert into student.xp_ledger (student_id, kind, xp, ref)
    select v_author, 'card_studied_by_other', r.xp, p_card || ':' || p_student
    from student.xp_rules r where r.key = 'card_studied_by_other' and r.active
    on conflict (student_id, kind, ref) do nothing;

    select * into v_rule from student.xp_rules where key = 'card_viewed' and active;
    if found then
      select coalesce(sum(xp), 0) into v_today from student.xp_ledger
      where student_id = p_student and kind = 'card_viewed' and created_at >= v_since;
      if v_rule.daily_cap is not null and v_today + v_rule.xp > v_rule.daily_cap then
        -- today's limit is used up; the card stays new so it can count another day
        return jsonb_build_object('studied', false, 'gained', 0, 'capped', true);
      end if;
      insert into student.xp_ledger (student_id, kind, xp, ref) values (p_student, 'card_viewed', v_rule.xp, p_card::text)
      on conflict (student_id, kind, ref) do nothing;
      if found then v_gain := v_rule.xp; end if;
    end if;
  end if;

  update student.card_views set studied_at = now() where student_id = p_student and card_id = p_card;
  return jsonb_build_object('studied', true, 'gained', v_gain);
end $$;

-- Lists for the "Create" form: every class, and the teachers who can be asked.
create or replace function student.card_form_lists() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'classes', (select coalesce(jsonb_agg(class), '[]'::jsonb) from (
        select distinct class from student.students_data where coalesce(class, '') <> '' and class <> 'Test') c),
    'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'name', t.name, 'about', t.about) order by t.name), '[]'::jsonb) from (
        select u.user_id, p.full_name as name, concat_ws(' · ', nullif(p.designation, ''), nullif(p.department, '')) as about
        from teacher_staff.app_users u join teacher_staff.users_profile p on p.teacher_id = u.user_id
        where u.role ~* '(^|,)\s*(teacher|vp|principal|cord)\s*(,|$)' and coalesce(p.full_name, '') <> '') t),
    'tags', (select coalesce(jsonb_agg(distinct jsonb_build_array(class_name, subject, chapter, topic)), '[]'::jsonb) from (
        select class_name, subject, chapter, topic from teacher_staff.qbank_questions where not archived
        union all
        select class_name, subject, chapter, topic from student.submissions where card_status = 'approved') g)
  );
$$;

update student.xp_rules set active = true
where key in ('card_approved', 'question_approved', 'card_viewed', 'card_studied_by_other', 't_review') and not active;

-- Teacher XP, now including reviews.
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
  union all
  -- Checking a student's flashcard or question, once per submission.
  select first_reviewed_by, 't_review', first_reviewed_at, id::text, 1
  from student.submissions where first_reviewed_by is not null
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

alter table student.submissions enable row level security;
alter table student.card_views  enable row level security;
revoke all on student.submissions, student.card_views from public, anon, authenticated;
grant  all on student.submissions, student.card_views to service_role;
grant  usage, select on all sequences in schema student to service_role;
revoke all on function student.card_open(text, bigint), student.card_done(text, bigint), student.card_form_lists() from public, anon, authenticated;
grant execute on function student.card_open(text, bigint), student.card_done(text, bigint), student.card_form_lists() to service_role;

notify pgrst, 'reload schema';
