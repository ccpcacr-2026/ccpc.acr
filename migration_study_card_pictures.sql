-- Flashcards with several pictures (up to three on each side, each with its own
-- description), and the XP for a card: 5 for the card and 1 for each picture,
-- for teachers and students alike.
-- A card keeps its pictures in card -> front_pics / back_pics as
-- [{"url": ..., "note": ...}]. A card saved earlier has front_image / back_image.
-- Additive: no column or table is changed. Run after migration_study_badges.sql;
-- if that file is run again, run this one again too.
begin;

create or replace function student.card_pictures(p_card jsonb) returns int
language sql immutable set search_path = '' as $$
  select coalesce(sum(case
    when jsonb_typeof(p_card -> (side || '_pics')) = 'array' then least(jsonb_array_length(p_card -> (side || '_pics')), 3)
    when coalesce(p_card ->> (side || '_image'), '') <> '' then 1
    else 0 end), 0)::int
  from unnest(array['front', 'back']) as side;
$$;
revoke all on function student.card_pictures(jsonb) from public, anon, authenticated;
grant execute on function student.card_pictures(jsonb) to service_role;

insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort) values
  ('card_picture',   'student', 'Each picture on your approved flashcard', 1, null, true, 3),
  ('t_card_picture', 'teacher', 'Each picture on your flashcard',          1, null, true, 11)
on conflict (key) do nothing;
-- A value an admin has set is left alone.
update student.xp_rules set xp = 5 where key in ('card_approved', 't_card') and edited_at is null;

-- ── Teacher XP, now with the pictures on flashcards ─────────────────────────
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
  -- Each picture on a teacher's flashcard.
  select student_id, 't_card_picture', created_at, id::text, student.card_pictures(card)
  from student.submissions where author_type = 'teacher' and card_status = 'approved' and student.card_pictures(card) > 0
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

-- ── What one XP entry was for, in words ─────────────────────────────────────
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
  elsif p_kind in ('t_card', 't_card_picture', 'card_viewed', 'card_approved', 'card_picture', 'question_approved') then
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

notify pgrst, 'reload schema';

commit;
