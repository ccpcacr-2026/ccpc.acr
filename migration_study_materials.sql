-- Study Zone step 4: the library (PDFs and videos), and XP for time really spent
-- reading or watching.
--
--   student.materials        study material, added by teachers, or by students
--                            and checked by a teacher
--   student.study_clock      the one thing each student has open right now
--   student.study_progress   seconds per student per item (and per page / video part)
--   student.study_time       seconds per student per day, which the XP comes from
--   storage bucket "study"   uploaded PDFs and short videos
--
-- "item" is 'm:<material id>' or 'book:<Google Drive id>' for an NCTB textbook.
-- Run after migration_study_streak.sql. Additive and idempotent. Replaces the views
-- student.study_days and teacher_staff.xp_entries.

create table if not exists student.materials (
  id                bigserial primary key,
  class_name        text        not null,
  subject           text        not null,
  chapter           text        not null,
  topic             text        not null,
  title             text        not null,
  kind              text        not null check (kind in ('pdf','video','youtube')),
  url               text        not null,
  vid               text,                              -- YouTube video id
  status            text        not null default 'pending' check (status in ('pending','approved','returned','rejected','removed')),
  owner_type        text        not null check (owner_type in ('teacher','student')),
  owner_id          text        not null,
  owner_name        text        not null default '',
  owner_class       text        not null default '',
  teacher_id        text        not null,              -- reviewer (the teacher themself for their own)
  teacher_name      text        not null default '',
  note              text        not null default '',
  reviewed_by       text,
  reviewed_by_name  text        not null default '',
  reviewed_at       timestamptz,
  first_reviewed_by text,
  first_reviewed_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists materials_class_idx on student.materials (class_name) where status = 'approved';
create index if not exists materials_owner_idx on student.materials (owner_type, owner_id, created_at desc);
create index if not exists materials_waiting_idx on student.materials (teacher_id) where status = 'pending';

create table if not exists student.study_clock (
  student_id text        primary key,
  item       text        not null,
  beat_at    timestamptz not null default now()
);

create table if not exists student.study_progress (
  student_id text        not null,
  item       text        not null,
  seconds    int         not null default 0,
  parts      jsonb       not null default '{}'::jsonb,  -- {page or video part: seconds counted}
  first_at   timestamptz not null default now(),
  primary key (student_id, item)
);

create table if not exists student.study_time (
  student_id text        not null,
  day        date        not null,                       -- Bangladesh date
  item       text        not null,
  seconds    int         not null default 0,
  first_at   timestamptz not null default now(),
  primary key (student_id, day, item)
);

-- One sign of life from the viewer. The database clock decides how much time
-- passed (never more than 30 s), only one item can be running, and a page or a
-- part of a video stops counting once it has had p_part_max seconds.
create or replace function student.study_beat(p_student text, p_item text, p_part text, p_part_max int, p_restart boolean) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_clock   student.study_clock%rowtype;
  v_rule    student.xp_rules%rowtype;
  v_day     date := (now() at time zone 'Asia/Dhaka')::date;
  v_since   timestamptz := (date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka');
  v_elapsed int := 0;
  v_credit  int := 0;
  v_had     int;
  v_seconds int;
  v_given   numeric;
  v_gain    numeric := 0;
  v_minute  int;
begin
  perform pg_advisory_xact_lock(hashtext('study:' || p_student));
  select * into v_clock from student.study_clock where student_id = p_student;
  if found and v_clock.item = p_item and not p_restart then
    v_elapsed := floor(extract(epoch from now() - v_clock.beat_at));
    if v_elapsed between 1 and 45 then v_credit := least(v_elapsed, 30); end if;
  end if;
  insert into student.study_clock (student_id, item, beat_at) values (p_student, p_item, now())
  on conflict (student_id) do update set item = excluded.item, beat_at = now();

  if v_credit > 0 and p_part_max is not null then
    select coalesce((parts ->> p_part)::int, 0) into v_had from student.study_progress where student_id = p_student and item = p_item;
    v_credit := greatest(0, least(v_credit, p_part_max - coalesce(v_had, 0)));
  end if;

  if v_credit > 0 then
    insert into student.study_progress as p (student_id, item, seconds, parts)
    values (p_student, p_item, v_credit, case when p_part_max is null then '{}'::jsonb else jsonb_build_object(p_part, v_credit) end)
    on conflict (student_id, item) do update
      set seconds = p.seconds + v_credit,
          parts = case when p_part_max is null then p.parts
                       else jsonb_set(p.parts, array[p_part], to_jsonb(coalesce((p.parts ->> p_part)::int, 0) + v_credit)) end;
    insert into student.study_time as t (student_id, day, item, seconds) values (p_student, v_day, p_item, v_credit)
    on conflict (student_id, day, item) do update set seconds = t.seconds + v_credit;
  end if;

  select coalesce(sum(seconds), 0) into v_seconds from student.study_time where student_id = p_student and day = v_day;
  select * into v_rule from student.xp_rules where key = 'study_minute' and active;
  if found then
    select coalesce(sum(xp), 0) into v_given from student.xp_ledger
    where student_id = p_student and kind = 'study_minute' and created_at >= v_since;
    for v_minute in 1 .. v_seconds / 60 loop
      exit when v_rule.daily_cap is not null and v_given + v_rule.xp > v_rule.daily_cap;
      insert into student.xp_ledger (student_id, kind, xp, ref) values (p_student, 'study_minute', v_rule.xp, v_day || ':' || v_minute)
      on conflict (student_id, kind, ref) do nothing;
      if found then v_given := v_given + v_rule.xp; v_gain := v_gain + v_rule.xp; end if;
    end loop;
  end if;

  return jsonb_build_object('counted', v_credit, 'seconds_today', v_seconds, 'xp_today', coalesce(v_given, 0), 'gained', v_gain,
    'capped', coalesce(v_rule.daily_cap is not null and v_given + v_rule.xp > v_rule.daily_cap, false));
end $$;

-- Disk space the uploads use, and how many files one uploader added today.
create or replace function student.study_storage(p_folder text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'bytes', (select coalesce(sum((metadata ->> 'size')::bigint), 0) from storage.objects where bucket_id = 'study'),
    'today', (select count(*) from storage.objects where bucket_id = 'study' and name like p_folder || '/%' and created_at > now() - interval '1 day'));
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study', 'study', true, 26214400, array['application/pdf','video/mp4','video/webm'])
on conflict (id) do nothing;

-- A minute or more of reading or watching also makes it a study day.
create or replace view student.study_days as
select student_id, (at at time zone 'Asia/Dhaka')::date as day, min(at) as at
from (
  select student_id, coalesce(submitted_at, started_at) as at from student.quiz_attempts where status <> 'in_progress'
  union all
  select student_id, studied_at from student.card_views where studied_at is not null
  union all
  select student_id, min(first_at) from student.study_time group by student_id, day having sum(seconds) >= 60
) x
group by 1, 2;

update student.xp_rules set active = true where key in ('material_approved', 'study_minute', 't_material') and not active;
update student.xp_rules set daily_cap = 50 where key = 't_material' and daily_cap is null;

-- Teacher XP, now including material.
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

alter table student.materials      enable row level security;
alter table student.study_clock    enable row level security;
alter table student.study_progress enable row level security;
alter table student.study_time     enable row level security;
revoke all on student.materials, student.study_clock, student.study_progress, student.study_time from public, anon, authenticated;
grant  all on student.materials, student.study_clock, student.study_progress, student.study_time to service_role;
grant  usage, select on all sequences in schema student to service_role;
revoke all on function student.study_beat(text, text, text, int, boolean), student.study_storage(text) from public, anon, authenticated;
grant execute on function student.study_beat(text, text, text, int, boolean), student.study_storage(text) to service_role;

notify pgrst, 'reload schema';
