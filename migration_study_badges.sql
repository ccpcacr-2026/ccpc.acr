-- Teacher flashcards, XP whenever something you shared is used, the
-- Clash-of-Clans style badges (six measures with three stars each), XP for
-- visiting and for every new record entered, and a saved history of every XP
-- gain and loss. Also the student leaderboard as teachers see it.
--
-- Run after migration_study_xp_admin.sql. If any earlier study migration is run
-- again, run the later ones again after it, this one last. Goals and XP values
-- an admin has saved are never overwritten. Additive: safe to run twice.

begin;

-- ── Teacher flashcards live beside the students' cards ─────────────────────
-- For author_type 'teacher', student_id holds the teacher's user id.
alter table student.submissions add column if not exists author_type text not null default 'student';
alter table student.submissions drop constraint if exists submissions_author_type_check;
alter table student.submissions add constraint submissions_author_type_check check (author_type in ('student', 'teacher'));
-- 'none': the card has no question with it (the allowed list only gets longer)
alter table student.submissions drop constraint if exists submissions_question_status_check;
alter table student.submissions add constraint submissions_question_status_check
  check (question_status in ('pending', 'approved', 'returned', 'rejected', 'none'));

-- Which teachers opened which colleague's material.
create table if not exists student.material_opens (
  material_id bigint      not null references student.materials(id) on delete cascade,
  user_id     text        not null,
  at          timestamptz not null default now(),
  primary key (material_id, user_id)
);
alter table student.material_opens enable row level security;
revoke all on student.material_opens from public, anon, authenticated;
grant  all on student.material_opens to service_role;

-- ── Visits: one counted each hour ────────────────────────────────────────────
-- Every hourly visit is kept; the rule's daily limit is applied by the views.
create table if not exists student.visits (
  audience text        not null check (audience in ('student', 'teacher')),
  user_id  text        not null,
  at       timestamptz not null default now(),
  primary key (audience, user_id, at)
);
alter table student.visits enable row level security;
revoke all on student.visits from public, anon, authenticated;
grant  all on student.visits to service_role;

create or replace function student.xp_visit(p_audience text, p_user text) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('visit:' || p_audience || ':' || p_user));
  insert into student.visits (audience, user_id)
  select p_audience, p_user
  where not exists (select 1 from student.visits
                    where audience = p_audience and user_id = p_user and at > now() - interval '1 hour');
end $$;

-- ── Information on a profile ────────────────────────────────────────────────
-- One XP for each filled field. The teacher profile page deletes and
-- re-inserts its lists on every save, so fields are counted, not followed row
-- by row: the first, second, third… filled field of each part earns once.
-- Changing a value or saving again adds nothing; emptying one takes it back.
create or replace function student.xp_filled(p jsonb) returns int
language sql immutable set search_path = '' as $$
  select count(*)::int
  from jsonb_each_text(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
  where btrim(coalesce(e.value, '')) not in ('', '-', '--', '[]', '{}');
$$;
revoke all on function student.xp_filled(jsonb) from public, anon, authenticated;
grant execute on function student.xp_filled(jsonb) to service_role;

-- Account settings (login email, category, flags) are not profile information.
create or replace view teacher_staff.profile_counts as
select user_id, source, n from (
  select p.teacher_id as user_id, 'f:profile'::text as source,
         student.xp_filled((to_jsonb(p) - array['teacher_id','email','category','updated_at','is_evaluatable','auth_ref','shortname',
                                              'employee_no','school_college','dob','nid_number','date_of_birth','national_id'])
           || jsonb_build_object('born', coalesce(p.date_of_birth::text, p.dob::text),
                                 'nid', coalesce(nullif(p.national_id::text, ''), p.nid_number::text))) as n
  from teacher_staff.users_profile p
  union all select teacher_id, 'f:education', sum(student.xp_filled(to_jsonb(r) - array['id','teacher_id']))::int from teacher_staff.education_records r group by teacher_id
  union all select teacher_id, 'f:children', sum(student.xp_filled(to_jsonb(r) - array['id','teacher_id']))::int from teacher_staff.children_info r group by teacher_id
  union all select teacher_id, 'f:siblings', sum(student.xp_filled(to_jsonb(r) - array['id','teacher_id']))::int from teacher_staff.siblings_info r group by teacher_id
  union all select teacher_id, 'f:countries', sum(student.xp_filled(to_jsonb(r) - array['id','teacher_id']))::int from teacher_staff.countries_visited r group by teacher_id
  union all select teacher_id, 'f:languages', sum(student.xp_filled(to_jsonb(r) - array['id','teacher_id']))::int from teacher_staff.language_skills r group by teacher_id
  union all select teacher_id, 'f:illness', sum(student.xp_filled(to_jsonb(r) - array['id','teacher_id']))::int from teacher_staff.chronic_diseases r group by teacher_id
  union all select teacher_id, 'f:spouse', sum(student.xp_filled(to_jsonb(r) - array['id','teacher_id','status']))::int from teacher_staff.spouse_details r group by teacher_id
) x where n > 0;

-- A student's personal details and what they filled in on the portal's forms.
-- Class, section and roll are the school's placing, not profile information.
create or replace view student.profile_counts as
select s.student_id as user_id, 's:profile'::text as source,
       max(student.xp_filled(jsonb_build_object('name', s.student_name, 'father', s.fathers_name, 'mother', s.mothers_name,
             'nick', s.nick_name, 'gender', s.gender, 'blood', s.blood, 'born', s.date_of_birth, 'house', s.house,
             'phone', s.phone_number, 'father_phone', s.father_phone, 'mother_phone', s.mother_phone, 'photo', s.photo))) as n
from student.students_data s where s.student_id is not null group by s.student_id
union all
select p.student_id, 's:forms', sum(student.xp_filled(p.data))::int
from student.portal_submissions p where p.student_id is not null
group by p.student_id having sum(student.xp_filled(p.data)) > 0;

-- When each of those was first there.
create table if not exists student.record_marks (
  user_id text        not null,
  source  text        not null,
  n       int         not null,
  at      timestamptz not null default now(),
  primary key (user_id, source, n)
);
-- false while that field is empty again. Kept, not deleted, so refilling it
-- cannot earn a second time.
alter table student.record_marks add column if not exists live boolean not null default true;
alter table student.record_marks enable row level security;
revoke all on student.record_marks, teacher_staff.profile_counts, student.profile_counts from public, anon, authenticated;
grant  all on student.record_marks to service_role;
grant  select on teacher_staff.profile_counts, student.profile_counts to service_role;

-- What was already on profiles counts for all time, not for this month's league.
insert into student.record_marks (user_id, source, n, at)
select c.user_id, c.source, g, (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') - interval '1 day'
from teacher_staff.profile_counts c cross join lateral generate_series(1, c.n) g
where c.user_id is not null and not exists (select 1 from student.record_marks where source like 'f:%')
on conflict do nothing;
insert into student.record_marks (user_id, source, n, at)
select c.user_id, c.source, g, (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') - interval '1 day'
from student.profile_counts c cross join lateral generate_series(1, c.n) g
where not exists (select 1 from student.record_marks where source like 's:%')
on conflict do nothing;

create or replace function student.xp_mark_records(p_user text) returns void
language sql set search_path = '' as $$
  insert into student.record_marks (user_id, source, n)
  select c.user_id, c.source, g from teacher_staff.profile_counts c cross join lateral generate_series(1, c.n) g
  where c.user_id = p_user
  on conflict do nothing;
  insert into student.record_marks (user_id, source, n)
  select c.user_id, c.source, g from student.profile_counts c cross join lateral generate_series(1, c.n) g
  where c.user_id = p_user
  on conflict do nothing;
  with filled as (
    select source, n from teacher_staff.profile_counts where user_id = p_user
    union all
    select source, n from student.profile_counts where user_id = p_user
  )
  update student.record_marks m
  set live = m.n <= coalesce((select max(f.n) from filled f where f.source = m.source), 0)
  where m.user_id = p_user and (m.source like 'f:%' or m.source like 's:%')
    and m.live is distinct from (m.n <= coalesce((select max(f.n) from filled f where f.source = m.source), 0));
$$;

create or replace function student.card_done(p_student text, p_card bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_view   student.card_views%rowtype;
  v_author text;
  v_by     text;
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
  select student_id, author_type into v_author, v_by from student.submissions where id = p_card and card_status = 'approved';
  if not found then return jsonb_build_object('studied', false, 'gained', 0); end if;

  -- A teacher's card is never "your own", even if the two id numbers match.
  if v_by = 'teacher' or v_author <> p_student then
    -- the author's point for this classmate, once per card (a teacher's
    -- point is worked out in teacher_staff.xp_entries instead)
    insert into student.xp_ledger (student_id, kind, xp, ref)
    select v_author, 'card_studied_by_other', r.xp, p_card || ':' || p_student
    from student.xp_rules r where r.key = 'card_studied_by_other' and r.active and v_by = 'student'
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

-- ── New XP rules ────────────────────────────────────────────────────────────
create temporary table _xp_new (key text primary key, audience text, label text, xp numeric, sort int, daily_cap numeric) on commit drop;
insert into _xp_new (key, audience, label, xp, sort) values
  ('t_lesson_import',           'teacher', 'Import a lesson plan',                       4, 8),
  ('t_plan_copy',               'teacher', 'Save another teacher''s lesson plan as your own', 2, 8),
  ('t_plan_use',                'teacher', 'Use another teacher''s lesson plan',         1, 8),
  ('t_card',                    'teacher', 'Write a flashcard',                          1, 11),
  ('t_used',                    'teacher', 'A student uses your quiz, material or flashcard', 1, 12),
  ('t_question_used',           'teacher', 'Another teacher uses your shared question',  1, 12),
  ('t_material_used',           'teacher', 'Another teacher opens your study material',  1, 12),
  ('t_curriculum_used',         'teacher', 'Another teacher copies your curriculum chapter', 1, 12),
  ('material_studied_by_other', 'student', 'A classmate studies your material',          1, 8),
  ('question_used',             'student', 'A teacher uses your question in a quiz',     1, 9);
insert into _xp_new values
  ('visit',   'student', 'Visit the portal (counted once an hour)', 1, 10, 5),
  ('t_visit', 'teacher', 'Visit the portal (counted once an hour)', 1, 13, 5),
  ('forum',    'student', 'Post or reply on the forum', 1, 11, null),
  ('record',   'student', 'Record something new (diary reply or form)', 1, 12, null),
  ('t_record', 'teacher', 'Record something new (leave, event, question paper, voucher…)', 1, 14, null),
  ('profile',   'student', 'Each filled field on your profile', 1, 13, null),
  ('t_profile', 'teacher', 'Each filled field on your profile', 1, 15, null);
insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort)
select key, audience, label, xp, daily_cap, true, sort from _xp_new
on conflict (key) do update set label = excluded.label, sort = excluded.sort where student.xp_rules.edited_at is null;
-- Writing a lesson plan is worth 7 (a value an admin has set is left alone).
update student.xp_rules set xp = 7 where key = 't_lesson' and edited_at is null;

-- ── Student XP, now also when classmates and teachers use what you made ─────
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
join student.xp_rules r on r.active and (r.key = 'daily_first' or (r.key = 'streak_7' and s.run % 7 = 0))
union all
-- A classmate studies your material for a minute or more.
select m.owner_id, r.key, r.xp, p.first_at, 'm' || m.id || '|' || p.student_id
from student.study_progress p
join student.materials m on p.item = 'm:' || m.id and m.owner_type = 'student' and m.status in ('approved', 'removed')
join student.xp_rules r on r.key = 'material_studied_by_other' and r.active
where p.seconds >= 60 and p.student_id <> m.owner_id
union all
-- A teacher puts your approved question in a quiz (once per quiz).
select s.student_id, r.key, r.xp, coalesce(q.published_at, q.created_at), q.id || ':' || s.id
from student.submissions s
join student.quizzes q on q.status <> 'draft' and q.bank_ids @> to_jsonb(s.bank_question_id)
join student.xp_rules r on r.key = 'question_used' and r.active
where s.author_type = 'student' and s.bank_question_id is not null
union all
-- Visits, up to the rule's limit for each day.
select v.user_id, r.key,
       case when r.daily_cap is null then r.xp else greatest(0, least(r.xp, r.daily_cap - r.xp * (v.n - 1))) end,
       v.at, 'v' || floor(extract(epoch from v.at))::bigint
from (select user_id, at, row_number() over (partition by user_id, (at at time zone 'Asia/Dhaka')::date order by at) as n
      from student.visits where audience = 'student') v
join student.xp_rules r on r.key = 'visit' and r.active
union all
-- Forum posts and replies, diary replies and group forms: each new one.
select n.student_id, r.key, r.xp, n.at, n.ref
from (
  select substr(author_id, 9) as student_id, 'forum'::text as kind, created_at as at, 'post:' || id as ref
  from teacher_staff.forum_posts where author_id like 'student:%' and not coalesce(is_system, false)
  union all
  select substr(author_id, 9), 'forum', created_at, 'reply:' || id
  from teacher_staff.forum_replies where author_id like 'student:%'
  union all
  select author_id, 'record', created_at, 'diary:' || id
  from teacher_staff.diary_entry_replies where author_role <> 'teacher'
  union all
  select leader_student_id, 'record', submitted_at, 'form:' || id
  from student.group_form_teams where is_submitted and submitted_at is not null
) n
join student.xp_rules r on r.key = n.kind and r.audience = 'student' and r.active
union all
select m.user_id, 'profile', r.xp::int, m.at, m.source || '#' || m.n
from student.record_marks m
cross join (select xp from student.xp_rules where key = 'profile' and active) r
where m.live and m.source like 's:%';

-- ── Teacher XP, now with flashcards and shared items ────────────────────────
create or replace view teacher_staff.xp_entries as
with plan_docs as (
  -- A plan a teacher has saved more than once is one document: using any of the
  -- repeats counts once. `doc` is the first of them.
  select id, created_by,
         min(id) over (partition by created_by, class_name, subject, version, chapter, lesson_number, topic,
           case when coalesce(chapter, '') = '' and coalesce(topic, '') = '' and lesson_number is null then id end) as doc
  from teacher_staff.lesson_plans
), raw as (
  -- Lesson plans written in the portal (not imported or copied), once per topic.
  select created_by as user_id, 't_lesson'::text as kind, min(created_at) as at,
         concat_ws('|', class_name, subject, coalesce(nullif(topic, ''), concat_ws(' ', chapter, lesson_number))) as ref,
         1::numeric as units
  from teacher_staff.lesson_plans
  where coalesce(source, '') not ilike '%import%' and coalesce(source, '') <> 'bulk_excel' and forked_from_id is null
  group by 1, 4
  union all
  -- Imported lesson plans; the same plan brought in twice counts once.
  select created_by, 't_lesson_import', min(created_at),
         concat_ws(' · ', class_name, subject, version, chapter, 'L' || lesson_number, topic), 1
  from teacher_staff.lesson_plans
  where (source ilike '%import%' or source = 'bulk_excel') and forked_from_id is null
  group by 1, 4
  union all
  -- Saving a colleague's plan as your own copy. Once for each plan.
  select c.created_by, 't_plan_copy', min(c.created_at), 'copy' || d.doc, 1
  from teacher_staff.lesson_plans c
  join plan_docs d on d.id = c.forked_from_id
  where c.created_by <> d.created_by
  group by c.created_by, d.doc
  union all
  -- Printing, exporting or building a quiz from a colleague's plan without
  -- saving a copy of it (a saved copy earns the higher amount instead).
  select u.user_id, 't_plan_use', min(u.at), 'use' || d.doc, 1
  from (
    select f.data ->> 'lesson_plan_id' as plan_id, f.author_id as user_id, f.created_at as at
    from teacher_staff.forum_posts f where f.is_system and f.data ->> 'action' = 'exported'
    union all
    select x.plan_id, q.created_by, q.created_at
    from student.quizzes q cross join lateral jsonb_array_elements_text(q.lesson_plan_ids) as x(plan_id)
    where q.status <> 'draft'
  ) u
  join plan_docs d on d.id::text = u.plan_id
  where u.user_id <> d.created_by
    and not exists (select 1 from teacher_staff.lesson_plans c join plan_docs o on o.id = c.forked_from_id
                    where o.doc = d.doc and c.created_by = u.user_id)
  group by u.user_id, d.doc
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
  from student.submissions where first_reviewed_by is not null and author_type = 'student'
  union all
  -- A lesson plan another teacher printed or exported, copied, or built a quiz
  -- from. Once for each teacher and plan.
  select d.created_by, 't_plan_used', min(u.at), 'plan' || d.doc || '|' || u.user_id, 1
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
  join plan_docs d on d.id::text = u.plan_id
  join teacher_staff.xp_teachers t on t.user_id = u.user_id
  where u.user_id <> d.created_by
  group by d.created_by, d.doc, u.user_id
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
  union all
  -- A flashcard the teacher wrote.
  select student_id, 't_card', created_at, id::text, 1
  from student.submissions where author_type = 'teacher' and card_status = 'approved'
  union all
  -- A student studies a teacher's flashcard (once per student and card).
  select s.student_id, 't_used', v.studied_at, 'c' || s.id || '|' || v.student_id, 1
  from student.card_views v
  join student.submissions s on s.id = v.card_id and s.author_type = 'teacher'
  where v.studied_at is not null
  union all
  -- A shared question another teacher put in a quiz or a question paper, or
  -- copied. Once for each teacher and question.
  select b.created_by, 't_question_used', min(u.at), 'q' || b.id || '|' || u.user_id, 1
  from (
    select x.question_id, q.created_by as user_id, q.created_at as at
    from student.quizzes q cross join lateral jsonb_array_elements_text(q.bank_ids) as x(question_id)
    where q.status <> 'draft'
    union all
    select i.item ->> 'bank_id', s.created_by, s.created_at
    from teacher_staff.qbank_sets s cross join lateral jsonb_array_elements(s.items) as i(item)
    where i.item ->> 'bank_id' is not null
    union all
    select c.forked_from_id::text, c.created_by, c.created_at
    from teacher_staff.qbank_questions c where c.forked_from_id is not null
  ) u
  join teacher_staff.qbank_questions b on b.id::text = u.question_id and b.contributed_by is null
  join teacher_staff.xp_teachers t on t.user_id = u.user_id
  where u.user_id <> b.created_by
  group by b.created_by, b.id, u.user_id
  union all
  -- Another teacher copied your curriculum chapter. Once for each teacher.
  select l.created_by, 't_curriculum_used', min(c.created_at), 'curr' || l.id || '|' || c.created_by, 1
  from teacher_staff.lesson_curricula c
  join teacher_staff.lesson_curricula l on l.id = c.forked_from_id
  join teacher_staff.xp_teachers t on t.user_id = c.created_by
  where c.created_by <> l.created_by
  group by l.created_by, l.id, c.created_by
  union all
  -- Another teacher opened your study material.
  select m.owner_id, 't_material_used', o.at, 'm' || m.id || '|' || o.user_id, 1
  from student.material_opens o
  join student.materials m on m.id = o.material_id and m.owner_type = 'teacher'
  join teacher_staff.xp_teachers t on t.user_id = o.user_id
  where o.user_id <> m.owner_id
  union all
  select user_id, 't_visit', at, 'v' || floor(extract(epoch from at))::bigint, 1
  from student.visits where audience = 'teacher'
  union all
  -- Each filled field on your profile.
  select m.user_id, 't_profile', m.at, m.source || '#' || m.n, 1
  from student.record_marks m
  where m.live and m.source like 'f:%'
  union all
  -- Other new records, each once. Editing one adds nothing.
  select teacher_id, 't_record', created_at, 'leave:' || id, 1 from teacher_staff.leave_requests
  union all
  select created_by, 't_record', created_at, 'event:' || id, 1 from teacher_staff.calendar_events
  where not coalesce(is_observance, false) and coalesce(source, '') <> 'google_holiday'
  union all
  select created_by, 't_record', created_at, 'paper:' || id, 1 from teacher_staff.qbank_sets
  union all
  select created_by, 't_record', created_at, 'curriculum:' || id, 1 from teacher_staff.lesson_curricula where forked_from_id is null
  union all
  -- Typed vouchers and bills only: more than five in one minute is an import.
  select v.created_by, 't_record', v.created_at, v.ref, 1
  from (
    select created_by, created_at, ref, count(*) over (partition by created_by, date_trunc('minute', created_at)) as together
    from (
      select created_by, created_at, 'voucher:' || id as ref from accounts.vouchers where tally_guid is null
      union all
      select created_by, created_at, 'bill:' || id from accounts.bills where voucher_id is null
    ) money
  ) v
  where v.together <= 5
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

-- ── Badges: six measures, three stars each ──────────────────────────────────
create table if not exists student.badge_goals (
  audience  text    not null check (audience in ('student', 'teacher')),
  track     text    not null check (track in ('xp', 'content', 'quizzes', 'questions', 'students', 'minutes')),
  title     text    not null,
  unit      text    not null,
  goal1     numeric not null,
  goal2     numeric not null,
  goal3     numeric not null,
  name1     text    not null,
  name2     text    not null,
  name3     text    not null,
  sort      int     not null default 0,
  edited_at timestamptz,
  edited_by text,
  primary key (audience, track)
);
alter table student.badge_goals enable row level security;
revoke all on student.badge_goals from public, anon, authenticated;
grant  all on student.badge_goals to service_role;

create temporary table _badges (like student.badge_goals) on commit drop;
insert into _badges (audience, track, title, unit, goal1, goal2, goal3, name1, name2, name3, sort) values
  ('teacher', 'xp',        'XP Hunter',      'XP',        100,  500, 2000, 'Rising Star',       'Pace Setter',      'Grand Mentor',        1),
  ('teacher', 'content',   'Content Builder','items',       5,   25,  100, 'Note Maker',        'Resource Builder', 'Knowledge Architect', 2),
  ('teacher', 'quizzes',   'Quiz Master',    'quizzes',     1,   10,   40, 'Quiz Starter',      'Quiz Captain',     'Quiz Grandmaster',    3),
  ('teacher', 'questions', 'Question Forge', 'questions',  20,  100,  500, 'Question Smith',    'Question Wizard',  'Question Sage',       4),
  ('teacher', 'students',  'Crowd Gatherer', 'students',   10,  100,  500, 'Class Favourite',   'Crowd Puller',     'Campus Hero',         5),
  ('teacher', 'minutes',   'Time Keeper',    'minutes',    60,  600, 3000, 'Attention Catcher', 'Focus Builder',    'Hour Legend',         6),
  ('student', 'xp',        'XP Hunter',      'XP',        200, 1000, 5000, 'Spark',             'Blaze',            'Supernova',           1),
  ('student', 'content',   'Card Maker',     'items',       3,   15,   50, 'Doodler',           'Craftsman',        'Master Maker',        2),
  ('student', 'quizzes',   'Quiz Warrior',   'quizzes',     3,   20,   60, 'Challenger',        'Gladiator',        'Warlord',             3),
  ('student', 'questions', 'Brain Teaser',   'questions',   3,   15,   50, 'Curious Mind',      'Puzzle Setter',    'Sphinx',              4),
  ('student', 'students',  'Helping Hand',   'classmates',  5,   25,  100, 'Buddy',             'Team Leader',      'Class Legend',        5),
  ('student', 'minutes',   'Study Magnet',   'minutes',    30,  180,  600, 'Page Turner',       'Crowd Reader',     'Library Titan',       6);
insert into student.badge_goals
select * from _badges
on conflict (audience, track) do update
  set title = excluded.title, unit = excluded.unit, goal1 = excluded.goal1, goal2 = excluded.goal2, goal3 = excluded.goal3,
      name1 = excluded.name1, name2 = excluded.name2, name3 = excluded.name3, sort = excluded.sort
  where student.badge_goals.edited_at is null;

-- Where a teacher stands on each measure.
create or replace function teacher_staff.badge_stats(p_user text) returns jsonb
language sql stable set search_path = '' as $$
  with qz as (select id from student.quizzes where created_by = p_user and status <> 'draft'),
  tries as (
    select a.student_id, a.started_at, a.submitted_at from student.quiz_attempts a join qz on qz.id = a.quiz_id
    where a.status <> 'in_progress'
  ),
  reading as (
    select p.student_id, p.seconds from student.study_progress p
    join student.materials m on p.item = 'm:' || m.id and m.owner_type = 'teacher' and m.owner_id = p_user
  ),
  cards as (
    select v.student_id from student.card_views v
    join student.submissions s on s.id = v.card_id and s.author_type = 'teacher' and s.student_id = p_user
    where v.studied_at is not null
  )
  select jsonb_build_object(
    'xp', teacher_staff.xp_total(p_user),
    'content',
      (select count(distinct (class_name, subject, topic)) from teacher_staff.lesson_plans
        where created_by = p_user and coalesce(source, '') not ilike '%import%' and forked_from_id is null)
      + (select count(*) from student.materials where owner_type = 'teacher' and owner_id = p_user and status = 'approved')
      + (select count(*) from student.submissions where author_type = 'teacher' and student_id = p_user and card_status = 'approved'),
    'quizzes', (select count(*) from qz),
    'questions', (select count(*) from teacher_staff.qbank_questions
        where created_by = p_user and not archived and contributed_by is null and forked_from_id is null
          and (text <> '' or image is not null) and jsonb_array_length(options) >= 2 and jsonb_array_length(correct) >= 1),
    'students', (select count(distinct student_id) from (
        select student_id from tries union all select student_id from reading where seconds >= 60 union all select student_id from cards) s),
    -- time students spent on this teacher's quizzes (3 hours at most per try),
    -- material and flashcards (5 seconds a card)
    'minutes', floor((
        (select coalesce(sum(least(greatest(extract(epoch from submitted_at - started_at), 0), 10800)), 0) from tries where submitted_at is not null)
        + (select coalesce(sum(seconds), 0) from reading)
        + (select count(*) * 5 from cards)) / 60)
  );
$$;

create or replace function student.badge_stats(p_student text) returns jsonb
language sql stable set search_path = '' as $$
  with reading as (
    select p.student_id, p.seconds from student.study_progress p
    join student.materials m on p.item = 'm:' || m.id and m.owner_type = 'student' and m.owner_id = p_student
    where p.student_id <> p_student
  ),
  cards as (
    select v.student_id from student.card_views v
    join student.submissions s on s.id = v.card_id and s.author_type = 'student' and s.student_id = p_student
    where v.studied_at is not null and v.student_id <> p_student
  )
  select jsonb_build_object(
    'xp', student.xp_total(p_student),
    'content',
      (select count(*) from student.submissions where author_type = 'student' and student_id = p_student and card_status = 'approved')
      + (select count(*) from student.materials where owner_type = 'student' and owner_id = p_student and status = 'approved'),
    'quizzes', (select count(distinct quiz_id) from student.quiz_attempts where student_id = p_student and status <> 'in_progress'),
    'questions', (select count(*) from student.submissions where author_type = 'student' and student_id = p_student and question_status = 'approved'),
    'students', (select count(distinct student_id) from (
        select student_id from reading where seconds >= 60 union all select student_id from cards) s),
    'minutes', floor(((select coalesce(sum(seconds), 0) from reading) + (select count(*) * 5 from cards)) / 60)
  );
$$;

-- ── XP history: every gain and loss, kept ───────────────────────────────────
-- Totals are worked out from records, so a deleted record simply stops
-- counting. This log keeps what happened: one line for each change.
create table if not exists student.xp_log (
  id          bigint generated always as identity primary key,
  audience    text        not null check (audience in ('student', 'teacher')),
  user_id     text        not null,
  kind        text        not null,
  ref         text        not null,
  delta       numeric     not null,
  at          timestamptz not null,                    -- when it was earned or lost
  recorded_at timestamptz not null default now()
);
create index if not exists xp_log_item on student.xp_log (audience, user_id, kind, ref);
create index if not exists xp_log_time on student.xp_log (audience, user_id, at desc);
alter table student.xp_log enable row level security;
revoke all on student.xp_log from public, anon, authenticated;
grant  all on student.xp_log to service_role;

-- Writes down whatever changed since last time and returns the total.
create or replace function student.xp_sync(p_audience text, p_user text) returns numeric
language plpgsql set search_path = '' as $$
declare v_total numeric;
begin
  perform pg_advisory_xact_lock(hashtext('xplog:' || p_audience || ':' || p_user));
  perform student.xp_mark_records(p_user);
  with current_xp as (
    select kind, coalesce(ref, '') as ref, sum(xp) as xp, min(at) as at
    from student.xp_entries where p_audience = 'student' and student_id = p_user group by 1, 2
    union all
    select kind, coalesce(ref, ''), sum(xp), min(at)
    from teacher_staff.xp_entries where p_audience = 'teacher' and user_id = p_user group by 1, 2
  ), logged as (
    select kind, ref, sum(delta) as xp from student.xp_log where audience = p_audience and user_id = p_user group by 1, 2
  )
  insert into student.xp_log (audience, user_id, kind, ref, delta, at)
  select p_audience, p_user, kind, ref, coalesce(c.xp, 0) - coalesce(l.xp, 0),
         -- something new is dated when it was done; a later change is dated now
         case when l.xp is null then coalesce(c.at, now()) else now() end
  from current_xp c full join logged l using (kind, ref)
  where coalesce(c.xp, 0) <> coalesce(l.xp, 0);

  select coalesce(sum(delta), 0) into v_total from student.xp_log where audience = p_audience and user_id = p_user;
  return case when p_audience = 'student' then greatest(0, v_total) else v_total end;
end $$;

-- What one XP entry was for, in words. Runs only for the server (see the grants
-- below). Counselling entries are never named.
create or replace function student.xp_detail(p_kind text, p_ref text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  head text := split_part(p_ref, '|', 1);          -- '41', 'plan12', 'm5', 'diary:7'
  who  text := nullif(split_part(p_ref, '|', 2), '');
  num  bigint := substring(split_part(p_ref, '|', 1) from '^(?:[a-z]+:?)?([0-9]{1,18})$')::bigint;
  tag  text := split_part(p_ref, ':', 1);
  key  text := nullif(split_part(p_ref, ':', 2), '');
  res  text;
begin
  if p_kind = 't_counselling' then return 'Counselling record'; end if;

  if p_kind = 't_lesson' then return replace(p_ref, '|', ' · ');
  elsif p_kind = 't_lesson_import' then return p_ref;
  elsif p_kind in ('t_plan_copy', 't_plan_use', 't_plan_used') then
    select concat_ws(' · ', l.class_name, l.subject, coalesce(nullif(l.topic, ''), l.chapter))
           || case when p_kind = 't_plan_used'
                   then coalesce(' — used by ' || (select full_name from teacher_staff.users_profile where teacher_id = who limit 1), '')
                   else coalesce(' — by ' || (select full_name from teacher_staff.users_profile where teacher_id = l.created_by limit 1), '') end
      into res from teacher_staff.lesson_plans l where l.id = num;
  elsif p_kind in ('t_quiz', 'exam') then
    select title into res from student.quizzes where id = num;
  elsif p_kind = 'question_used' then
    select title into res from student.quizzes where id = tag::bigint;
  elsif p_kind = 't_used' then
    if head like 'm%' then select title into res from student.materials where id = num;
    elsif head like 'c%' then select 'Flashcard: ' || concat_ws(' · ', subject, topic) into res from student.submissions where id = num;
    else select title into res from student.quizzes where id = num;
    end if;
    res := concat_ws(' — ', res, (select student_name from student.students_data where student_id = who limit 1));
  elsif p_kind in ('t_question', 't_question_used') then
    select left(btrim(regexp_replace(regexp_replace(coalesce(nullif(text, ''), 'Picture question'), '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')), 90)
      into res from teacher_staff.qbank_questions where id = num;
    if p_kind = 't_question_used' then
      res := concat_ws(' — used by ', res, (select full_name from teacher_staff.users_profile where teacher_id = who limit 1));
    end if;
  elsif p_kind in ('t_material', 't_material_used', 'material_approved', 'material_studied_by_other') then
    select title into res from student.materials where id = num;
    if p_kind = 't_material_used' then
      res := concat_ws(' — opened by ', res, (select full_name from teacher_staff.users_profile where teacher_id = who limit 1));
    end if;
  elsif p_kind = 't_review' and head like 'm%' then
    select concat_ws(' — ', title, owner_name) into res from student.materials where id = num;
  elsif p_kind = 't_review' then
    select concat_ws(' — ', concat_ws(' · ', subject, topic), student_name) into res from student.submissions where id = num;
  elsif p_kind in ('t_card', 'card_viewed', 'card_approved', 'question_approved') then
    select concat_ws(' · ', subject, chapter, topic) into res from student.submissions where id = num;
  elsif p_kind = 'card_studied_by_other' then
    select concat_ws(' · ', subject, chapter, topic) into res from student.submissions where id = tag::bigint;
  elsif p_kind = 't_curriculum_used' then
    select concat_ws(' · ', class_name, subject, chapter)
           || coalesce(' — copied by ' || (select full_name from teacher_staff.users_profile where teacher_id = who limit 1), '')
      into res from teacher_staff.lesson_curricula where id = num;
  elsif p_kind = 't_marks' then
    res := concat_ws(' · ',
      (select student_name from student.students_data where student_id = split_part(p_ref, '|', 3) limit 1),
      (select name from exam.subjects where id = split_part(p_ref, '|', 2)::bigint),
      (select name from exam.exams where id = head::bigint));
  elsif p_kind = 't_report' and tag = 'referral' then
    select 'Case sent to ' || coalesce((select full_name from teacher_staff.users_profile where teacher_id = r.to_user_id limit 1), r.to_user_id)
      into res from teacher_staff.diary_case_referrals r where r.id = num;
  elsif (p_kind in ('t_diary', 't_discipline', 't_report')) and tag = 'diary' then
    select concat_ws(' — ',
             case when jsonb_typeof(e.audience -> 'student_ids') = 'array' and jsonb_array_length(e.audience -> 'student_ids') = 1
                    then (select student_name from student.students_data where student_id = e.audience -> 'student_ids' ->> 0 limit 1)
                  when jsonb_typeof(e.audience -> 'student_ids') = 'array' and jsonb_array_length(e.audience -> 'student_ids') > 1
                    then jsonb_array_length(e.audience -> 'student_ids') || ' students'
                  else nullif(concat_ws(' ', e.audience ->> 'class', e.audience ->> 'section'), '') end,
             nullif(e.subject, ''))
      into res from teacher_staff.student_diary_entries e where e.id = num;
  elsif p_kind in ('t_interaction', 'record') and tag in ('reply', 'diary') then
    select left(message, 90) into res from teacher_staff.diary_entry_replies where id = num;
  elsif p_kind = 't_interaction' and tag = 'announcement' then
    select title into res from public.announcements where id = num;
  elsif p_kind = 't_interaction' and tag = 'club' then
    select left(message, 90) into res from teacher_staff.club_notices where id = num;
  elsif p_kind in ('t_forum', 'forum') and tag = 'post' then
    select left(btrim(regexp_replace(body, '\s+', ' ', 'g')), 90) into res from teacher_staff.forum_posts where id = key::uuid;
  elsif p_kind in ('t_forum', 'forum') then
    select left(btrim(regexp_replace(body, '\s+', ' ', 'g')), 90) into res from teacher_staff.forum_replies where id = key::uuid;
  elsif p_kind = 't_omr' then
    select concat_ws(' · ', exam_title, class, subject) into res from student.omr_exam_batches where id = num;
  elsif p_kind = 't_form_review' or (p_kind = 'record' and tag = 'form') then
    select concat_ws(' · ', g.title, t.reference_number::text) into res
    from student.group_form_teams t join student.group_forms g on g.id = t.group_form_id where t.id = num;
  elsif p_kind = 't_evaluation' then
    select (select full_name from teacher_staff.users_profile where teacher_id = e.evaluated_id::text limit 1)
      into res from teacher_staff.committee_evaluations_new e where e.id = num;
  elsif p_kind = 't_attendance' then res := 'Attendance of ' || key;
  elsif p_kind = 't_record' then
    case tag
      when 'leave' then select 'Leave from ' || start_date into res from teacher_staff.leave_requests where id = num;
      when 'event' then select 'Event: ' || title into res from teacher_staff.calendar_events where id = num;
      when 'paper' then select 'Question paper: ' || name into res from teacher_staff.qbank_sets where id = num;
      when 'curriculum' then select 'Curriculum: ' || concat_ws(' · ', class_name, subject, chapter) into res from teacher_staff.lesson_curricula where id = num;
      when 'voucher' then select 'Voucher ' || voucher_number into res from accounts.vouchers where id = num;
      when 'bill' then select 'Bill: ' || title into res from accounts.bills where id = num;
      else res := null;
    end case;
  elsif p_kind in ('profile', 't_profile') then
    res := case split_part(p_ref, '#', 1)
      when 'f:profile' then 'Profile information' when 'f:education' then 'Education record'
      when 'f:children' then 'Child' when 'f:siblings' then 'Sibling' when 'f:countries' then 'Country visited'
      when 'f:languages' then 'Language' when 'f:illness' then 'Health information' when 'f:spouse' then 'Spouse information'
      when 's:profile' then 'Profile information' when 's:forms' then 'Form answer' end;
  end if;
  return nullif(res, '');
exception when others then
  return null;   -- an unreadable reference must never break the history
end $$;

-- The history as it is shown: gains and losses apart, one line per day and way,
-- each with what it was for (the latest 40 of a line).
create or replace function student.xp_history(p_audience text, p_user text) returns jsonb
language sql stable set search_path = '' as $$
  with g as (
    select (l.at at time zone 'Asia/Dhaka')::date as day, l.kind, r.label, sign(l.delta) as way,
           sum(l.delta) as xp, count(*) as times, max(l.at) as last
    from student.xp_log l
    left join student.xp_rules r on r.key = case when l.kind = 'exam' then 'exam_mark' else l.kind end
    where l.audience = p_audience and l.user_id = p_user
    group by 1, l.kind, r.label, sign(l.delta)
    order by 1 desc, max(l.at) desc
    limit 150
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'day', g.day, 'kind', g.kind, 'label', g.label, 'xp', g.xp, 'times', g.times, 'last', g.last,
           'items', (
             select jsonb_agg(jsonb_build_object(
                      'at', to_char(i.at at time zone 'Asia/Dhaka', 'FMHH12:MI AM'), 'xp', i.delta,
                      'what', student.xp_detail(g.kind, i.ref)) order by i.at desc)
             from (
               select x.at, x.delta, x.ref from student.xp_log x
               where x.audience = p_audience and x.user_id = p_user and x.kind = g.kind
                 and (x.at at time zone 'Asia/Dhaka')::date = g.day and sign(x.delta) = g.way
               order by x.at desc limit 40
             ) i)
         ) order by g.day desc, g.last desc), '[]'::jsonb)
  from g;
$$;
revoke all on function student.xp_detail(text, text) from public, anon, authenticated;
grant execute on function student.xp_detail(text, text) to service_role;

revoke all on function teacher_staff.badge_stats(text), student.badge_stats(text), student.card_done(text, bigint),
  student.xp_visit(text, text), student.xp_sync(text, text), student.xp_history(text, text), student.xp_mark_records(text) from public, anon, authenticated;
grant execute on function teacher_staff.badge_stats(text), student.badge_stats(text), student.card_done(text, bigint),
  student.xp_visit(text, text), student.xp_sync(text, text), student.xp_history(text, text), student.xp_mark_records(text) to service_role;
-- ── Student leaderboard for teachers ────────────────────────────────────────
-- The classes there are, with their sessions and sections.
create or replace function student.xp_groups() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(g order by g.class, g.session desc), '[]'::jsonb) from (
    select class, session, student.xp_wing(class) as wing, count(*) as students,
           coalesce(jsonb_agg(distinct section) filter (where section is not null), '[]'::jsonb) as sections
    from student.students_data where class is not null group by class, session
  ) g;
$$;

-- p_scope: section | class | wing (p_wing: School, College, BBA) | all.
-- A class or section lists everybody; the larger ones the best 100.
create or replace function student.xp_board(p_scope text, p_wing text, p_class text, p_session text, p_section text, p_month boolean) returns jsonb
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  return (
  with pool as (
    select student_id, student_name, class, section, roll, photo from student.students_data
    where case p_scope
            when 'section' then class = p_class and session is not distinct from p_session and section is not distinct from p_section
            when 'class'   then class = p_class and session is not distinct from p_session
            when 'wing'    then class <> 'Test' and student.xp_wing(class) = p_wing
            else class <> 'Test'
          end
  ), m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since),
  tot as (
    select e.student_id, sum(e.xp) as xp from student.xp_entries e cross join m
    where e.student_id in (select student_id from pool) and (not p_month or e.at >= m.since)
    group by e.student_id
  ), ranked as (
    select p.*, greatest(coalesce(t.xp, 0), 0) as xp, rank() over (order by greatest(coalesce(t.xp, 0), 0) desc) as place
    from pool p left join tot t on t.student_id = p.student_id
  )
  select jsonb_build_object(
    'size', (select count(*) from ranked),
    'earning', (select count(*) from ranked where xp > 0),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('place', place, 'xp', xp, 'student_id', student_id, 'name', student_name,
                     'class', class, 'section', section, 'roll', roll, 'photo', photo)
                     order by place, student_name), '[]'::jsonb)
            from (select * from ranked where xp > 0 or p_scope in ('section', 'class')
                  order by place, student_name limit case when p_scope in ('section', 'class') then 500 else 100 end) t)
  )
  );
end
$$;
revoke all on function student.xp_groups(), student.xp_board(text, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function student.xp_groups(), student.xp_board(text, text, text, text, text, boolean) to service_role;

-- The students' own ranking and past winners, now with the roll number so a
-- name can be shown as name + class-section-roll.
create or replace function student.xp_leaderboard(p_student text, p_scope text, p_month boolean) returns jsonb
language plpgsql stable set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  return (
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
    'top', (select coalesce(jsonb_agg(jsonb_build_object('place', place, 'xp', xp, 'name', student_name, 'class', class, 'section', section, 'roll', (select s.roll from student.students_data s where s.student_id = t.student_id limit 1),
                     'photo', photo, 'me', student_id = p_student) order by place, student_name), '[]'::jsonb)
            from (select * from ranked where xp > 0 order by place, student_name limit 10) t)
  )
  );
end
$$;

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
    select month, jsonb_agg(jsonb_build_object('place', place, 'name', student_name, 'class', class, 'section', section, 'roll', (select s.roll from student.students_data s where s.student_id = ranked.student_id limit 1),
      'photo', (select s.photo from student.students_data s where s.student_id = ranked.student_id limit 1), 'xp', xp) order by place, student_name) as winners
    from ranked where place <= 3 group by month order by month desc limit 6
  ) t;
$$;

-- The teachers' ranking and winners, with a picture for every name.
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
                     'photo', photo_url, 'me', user_id = p_user) order by place, name), '[]'::jsonb)
            from (select * from ranked where xp > 0 order by place, name limit 20) t)
  );
$$;

create or replace function teacher_staff.xp_winners() returns jsonb
language sql stable set search_path = '' as $$
  with sums as (
    select to_char(date_trunc('month', e.at at time zone 'Asia/Dhaka'), 'YYYY-MM') as month, t.name, t.about, t.photo_url, sum(e.xp) as xp
    from teacher_staff.xp_entries e join teacher_staff.xp_teachers t on t.user_id = e.user_id
    where e.at < (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka')
    group by 1, t.user_id, t.name, t.about, t.photo_url having sum(e.xp) > 0
  ),
  ranked as (select *, rank() over (partition by month order by xp desc) as place from sums),
  months as (
    select month, jsonb_agg(jsonb_build_object('place', place, 'name', name, 'about', about, 'photo', photo_url, 'xp', xp) order by place, name) as winners
    from ranked where place <= 3 group by month order by month desc limit 6
  )
  select coalesce(jsonb_agg(jsonb_build_object('month', month, 'winners', winners) order by month desc), '[]'::jsonb) from months;
$$;

revoke all on teacher_staff.xp_entries, student.xp_entries from public, anon, authenticated;
grant select on teacher_staff.xp_entries, student.xp_entries to service_role;

notify pgrst, 'reload schema';

commit;
