-- XP for learning paths.
--   student: each step completed (ledger kind path_step, once per material)
--   teacher: each step of a path they publish (t_path_step, once per material)
-- Both values are rows of student.xp_rules, so Study Zone Settings changes them.
-- Additive. Run after migration_study_paths.sql and migration_study_card_pictures.sql;
-- if a file that redefines teacher_staff.xp_entries or student.xp_detail is run
-- again, run this one again too.

alter table student.study_paths add column if not exists published_at timestamptz;
update student.study_paths set published_at = created_at where published and published_at is null;

insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort) values
  ('path_step',   'student', 'Complete a step of a learning path',        2, null, true, 8),
  ('t_path_step', 'teacher', 'Each step of a learning path you publish',  5, null, true, 11)
on conflict (key) do nothing;

create or replace view teacher_staff.xp_entries as
WITH plan_docs AS (
         SELECT lesson_plans.id,
            lesson_plans.created_by,
            min(lesson_plans.id) OVER (PARTITION BY lesson_plans.created_by, lesson_plans.class_name, lesson_plans.subject, lesson_plans.version, lesson_plans.chapter, lesson_plans.lesson_number, lesson_plans.topic, (
                CASE
                    WHEN COALESCE(lesson_plans.chapter, ''::text) = ''::text AND COALESCE(lesson_plans.topic, ''::text) = ''::text AND lesson_plans.lesson_number IS NULL THEN lesson_plans.id
                    ELSE NULL::bigint
                END)) AS doc
           FROM teacher_staff.lesson_plans
        ), raw AS (
         SELECT lesson_plans.created_by AS user_id,
            't_lesson'::text AS kind,
            min(lesson_plans.created_at) AS at,
            concat_ws('|'::text, lesson_plans.class_name, lesson_plans.subject, COALESCE(NULLIF(lesson_plans.topic, ''::text), concat_ws(' '::text, lesson_plans.chapter, lesson_plans.lesson_number))) AS ref,
            1::numeric AS units
           FROM teacher_staff.lesson_plans
          WHERE COALESCE(lesson_plans.source, ''::text) !~~* '%import%'::text AND COALESCE(lesson_plans.source, ''::text) <> 'bulk_excel'::text AND lesson_plans.forked_from_id IS NULL
          GROUP BY lesson_plans.created_by, (concat_ws('|'::text, lesson_plans.class_name, lesson_plans.subject, COALESCE(NULLIF(lesson_plans.topic, ''::text), concat_ws(' '::text, lesson_plans.chapter, lesson_plans.lesson_number))))
        UNION ALL
         SELECT lesson_plans.created_by,
            't_lesson_import'::text,
            min(lesson_plans.created_at) AS min,
            concat_ws(' · '::text, lesson_plans.class_name, lesson_plans.subject, lesson_plans.version, lesson_plans.chapter, 'L'::text || lesson_plans.lesson_number, lesson_plans.topic) AS concat_ws,
            1
           FROM teacher_staff.lesson_plans
          WHERE (lesson_plans.source ~~* '%import%'::text OR lesson_plans.source = 'bulk_excel'::text) AND lesson_plans.forked_from_id IS NULL
          GROUP BY lesson_plans.created_by, (concat_ws(' · '::text, lesson_plans.class_name, lesson_plans.subject, lesson_plans.version, lesson_plans.chapter, 'L'::text || lesson_plans.lesson_number, lesson_plans.topic))
        UNION ALL
         SELECT c.created_by,
            't_plan_copy'::text,
            min(c.created_at) AS min,
            'copy'::text || d.doc,
            1
           FROM teacher_staff.lesson_plans c
             JOIN plan_docs d ON d.id = c.forked_from_id
          WHERE c.created_by <> d.created_by
          GROUP BY c.created_by, d.doc
        UNION ALL
         SELECT u.user_id,
            't_plan_use'::text,
            min(u.at) AS min,
            'use'::text || d.doc,
            1
           FROM ( SELECT f.data ->> 'lesson_plan_id'::text AS plan_id,
                    f.author_id AS user_id,
                    f.created_at AS at
                   FROM teacher_staff.forum_posts f
                  WHERE f.is_system AND (f.data ->> 'action'::text) = 'exported'::text
                UNION ALL
                 SELECT x.plan_id,
                    q.created_by,
                    q.created_at
                   FROM student.quizzes q
                     CROSS JOIN LATERAL jsonb_array_elements_text(q.lesson_plan_ids) x(plan_id)
                  WHERE q.status <> 'draft'::text) u
             JOIN plan_docs d ON d.id::text = u.plan_id
          WHERE u.user_id <> d.created_by AND NOT (EXISTS ( SELECT 1
                   FROM teacher_staff.lesson_plans c
                     JOIN plan_docs o ON o.id = c.forked_from_id
                  WHERE o.doc = d.doc AND c.created_by = u.user_id))
          GROUP BY u.user_id, d.doc
        UNION ALL
         SELECT q.created_by,
            't_quiz'::text,
            min(COALESCE(a.submitted_at, a.started_at)) AS min,
            q.id::text AS id,
            1
           FROM student.quizzes q
             JOIN student.quiz_attempts a ON a.quiz_id = q.id AND a.status <> 'in_progress'::text
          WHERE q.status <> 'draft'::text
          GROUP BY q.created_by, q.id
        UNION ALL
         SELECT qbank_questions.created_by,
            't_question'::text,
            qbank_questions.created_at,
            qbank_questions.id::text AS id,
            1
           FROM teacher_staff.qbank_questions
          WHERE NOT qbank_questions.archived AND qbank_questions.contributed_by IS NULL AND qbank_questions.forked_from_id IS NULL AND (qbank_questions.text <> ''::text OR qbank_questions.image IS NOT NULL) AND jsonb_array_length(qbank_questions.options) >= 2 AND jsonb_array_length(qbank_questions.correct) >= 1
        UNION ALL
         SELECT xp_activity.user_id,
            't_active'::text,
            ((xp_activity.day + '12:00:00'::time without time zone) AT TIME ZONE 'Asia/Dhaka'::text) AS timezone,
            xp_activity.day::text AS day,
            floor(xp_activity.minutes::numeric / 5.0) AS floor
           FROM teacher_staff.xp_activity
        UNION ALL
         SELECT exam_marks.updated_by,
            't_marks'::text,
            min(exam_marks.updated_at) AS min,
            concat_ws('|'::text, exam_marks.exam_id, exam_marks.subject_id, exam_marks.student_id) AS concat_ws,
            1
           FROM exam.exam_marks
          WHERE exam_marks.updated_by IS NOT NULL
          GROUP BY exam_marks.updated_by, exam_marks.exam_id, exam_marks.subject_id, exam_marks.student_id
        UNION ALL
         SELECT student_diary_entries.teacher_id,
                CASE
                    WHEN student_diary_entries.entry_type = 'counselling'::text THEN 't_counselling'::text
                    WHEN student_diary_entries.case_type = 'committee'::text THEN 't_report'::text
                    WHEN student_diary_entries.entry_type = 'discipline'::text THEN 't_discipline'::text
                    ELSE 't_diary'::text
                END AS "case",
            student_diary_entries.created_at,
            'diary:'::text || student_diary_entries.id,
            1
           FROM teacher_staff.student_diary_entries
        UNION ALL
         SELECT diary_entry_replies.author_id,
            't_interaction'::text,
            diary_entry_replies.created_at,
            'reply:'::text || diary_entry_replies.id,
            1
           FROM teacher_staff.diary_entry_replies
          WHERE diary_entry_replies.author_role = 'teacher'::text
        UNION ALL
         SELECT announcements.created_by,
            't_interaction'::text,
            announcements.created_at,
            'announcement:'::text || announcements.id,
            1
           FROM announcements
        UNION ALL
         SELECT club_notices.posted_by,
            't_interaction'::text,
            club_notices.created_at,
            'club:'::text || club_notices.id,
            1
           FROM teacher_staff.club_notices
        UNION ALL
         SELECT forum_posts.author_id,
            't_forum'::text,
            forum_posts.created_at,
            'post:'::text || forum_posts.id,
            1
           FROM teacher_staff.forum_posts
          WHERE NOT COALESCE(forum_posts.is_system, false)
        UNION ALL
         SELECT forum_replies.author_id,
            't_forum'::text,
            forum_replies.created_at,
            'forumreply:'::text || forum_replies.id,
            1
           FROM teacher_staff.forum_replies
        UNION ALL
         SELECT omr_exam_batches.created_by,
            't_omr'::text,
            omr_exam_batches.created_at,
            omr_exam_batches.id::text AS id,
            1
           FROM student.omr_exam_batches
        UNION ALL
         SELECT group_form_teams.review_status_by,
            't_form_review'::text,
            group_form_teams.review_status_at,
            group_form_teams.id::text AS id,
            1
           FROM student.group_form_teams
          WHERE group_form_teams.review_status_by IS NOT NULL AND group_form_teams.review_status_at IS NOT NULL
        UNION ALL
         SELECT committee_evaluations_new.evaluated_by_id,
            't_evaluation'::text,
            committee_evaluations_new.date,
            committee_evaluations_new.id::text AS id,
            1
           FROM teacher_staff.committee_evaluations_new
          WHERE committee_evaluations_new.date IS NOT NULL
        UNION ALL
         SELECT diary_case_referrals.from_user_id,
            't_report'::text,
            diary_case_referrals.created_at,
            'referral:'::text || diary_case_referrals.id,
            1
           FROM teacher_staff.diary_case_referrals
        UNION ALL
         SELECT manual_attendance_overrides.marked_by,
            't_attendance'::text,
            min(manual_attendance_overrides.created_at) AS min,
            'attendance:'::text || manual_attendance_overrides.date,
            1
           FROM student.manual_attendance_overrides
          GROUP BY manual_attendance_overrides.marked_by, manual_attendance_overrides.date
        UNION ALL
         SELECT q.created_by,
            't_used'::text,
            min(COALESCE(a.submitted_at, a.started_at)) AS min,
            (q.id || '|'::text) || a.student_id,
            1
           FROM student.quizzes q
             JOIN student.quiz_attempts a ON a.quiz_id = q.id AND a.status <> 'in_progress'::text
          GROUP BY q.created_by, q.id, a.student_id
        UNION ALL
         SELECT submissions.first_reviewed_by,
            't_review'::text,
            submissions.first_reviewed_at,
            submissions.id::text AS id,
            1
           FROM student.submissions
          WHERE submissions.first_reviewed_by IS NOT NULL AND submissions.author_type = 'student'::text
        UNION ALL
         SELECT d.created_by,
            't_plan_used'::text,
            min(u.at) AS min,
            (('plan'::text || d.doc) || '|'::text) || u.user_id,
            1
           FROM ( SELECT f.data ->> 'lesson_plan_id'::text AS plan_id,
                    f.author_id AS user_id,
                    f.created_at AS at
                   FROM teacher_staff.forum_posts f
                  WHERE f.is_system AND (f.data ->> 'action'::text) = 'exported'::text
                UNION ALL
                 SELECT c.forked_from_id::text AS forked_from_id,
                    c.created_by,
                    c.created_at
                   FROM teacher_staff.lesson_plans c
                  WHERE c.forked_from_id IS NOT NULL
                UNION ALL
                 SELECT x.plan_id,
                    q.created_by,
                    q.created_at
                   FROM student.quizzes q
                     CROSS JOIN LATERAL jsonb_array_elements_text(q.lesson_plan_ids) x(plan_id)
                  WHERE q.status <> 'draft'::text) u
             JOIN plan_docs d ON d.id::text = u.plan_id
             JOIN teacher_staff.xp_teachers t ON t.user_id = u.user_id
          WHERE u.user_id <> d.created_by
          GROUP BY d.created_by, d.doc, u.user_id
        UNION ALL
         SELECT materials.owner_id,
            't_material'::text,
            materials.created_at,
            materials.id::text AS id,
            1
           FROM student.materials
          WHERE materials.owner_type = 'teacher'::text AND materials.status = 'approved'::text
        UNION ALL
         SELECT materials.first_reviewed_by,
            't_review'::text,
            materials.first_reviewed_at,
            'm'::text || materials.id,
            1
           FROM student.materials
          WHERE materials.owner_type = 'student'::text AND materials.first_reviewed_by IS NOT NULL
        UNION ALL
         SELECT m.owner_id,
            't_used'::text,
            p.first_at,
            (('m'::text || m.id) || '|'::text) || p.student_id,
            1
           FROM student.study_progress p
             JOIN student.materials m ON p.item = ('m:'::text || m.id) AND m.owner_type = 'teacher'::text
          WHERE p.seconds >= 60
        UNION ALL
         SELECT submissions.student_id,
            't_card'::text,
            submissions.created_at,
            submissions.id::text AS id,
            1
           FROM student.submissions
          WHERE submissions.author_type = 'teacher'::text AND submissions.card_status = 'approved'::text
        UNION ALL
         SELECT submissions.student_id,
            't_card_picture'::text,
            submissions.created_at,
            submissions.id::text AS id,
            student.card_pictures(submissions.card) AS card_pictures
           FROM student.submissions
          WHERE submissions.author_type = 'teacher'::text AND submissions.card_status = 'approved'::text AND student.card_pictures(submissions.card) > 0
        UNION ALL
         SELECT s.student_id,
            't_used'::text,
            v.studied_at,
            (('c'::text || s.id) || '|'::text) || v.student_id,
            1
           FROM student.card_views v
             JOIN student.submissions s ON s.id = v.card_id AND s.author_type = 'teacher'::text
          WHERE v.studied_at IS NOT NULL
        UNION ALL
         SELECT b.created_by,
            't_question_used'::text,
            min(u.at) AS min,
            (('q'::text || b.id) || '|'::text) || u.user_id,
            1
           FROM ( SELECT x.question_id,
                    q.created_by AS user_id,
                    q.created_at AS at
                   FROM student.quizzes q
                     CROSS JOIN LATERAL jsonb_array_elements_text(q.bank_ids) x(question_id)
                  WHERE q.status <> 'draft'::text
                UNION ALL
                 SELECT i.item ->> 'bank_id'::text,
                    s.created_by,
                    s.created_at
                   FROM teacher_staff.qbank_sets s
                     CROSS JOIN LATERAL jsonb_array_elements(s.items) i(item)
                  WHERE (i.item ->> 'bank_id'::text) IS NOT NULL
                UNION ALL
                 SELECT c.forked_from_id::text AS forked_from_id,
                    c.created_by,
                    c.created_at
                   FROM teacher_staff.qbank_questions c
                  WHERE c.forked_from_id IS NOT NULL) u
             JOIN teacher_staff.qbank_questions b ON b.id::text = u.question_id AND b.contributed_by IS NULL
             JOIN teacher_staff.xp_teachers t ON t.user_id = u.user_id
          WHERE u.user_id <> b.created_by
          GROUP BY b.created_by, b.id, u.user_id
        UNION ALL
         SELECT l.created_by,
            't_curriculum_used'::text,
            min(c.created_at) AS min,
            (('curr'::text || l.id) || '|'::text) || c.created_by,
            1
           FROM teacher_staff.lesson_curricula c
             JOIN teacher_staff.lesson_curricula l ON l.id = c.forked_from_id
             JOIN teacher_staff.xp_teachers t ON t.user_id = c.created_by
          WHERE c.created_by <> l.created_by
          GROUP BY l.created_by, l.id, c.created_by
        UNION ALL
         SELECT m.owner_id,
            't_material_used'::text,
            o.at,
            (('m'::text || m.id) || '|'::text) || o.user_id,
            1
           FROM student.material_opens o
             JOIN student.materials m ON m.id = o.material_id AND m.owner_type = 'teacher'::text
             JOIN teacher_staff.xp_teachers t ON t.user_id = o.user_id
          WHERE o.user_id <> m.owner_id
        UNION ALL
         SELECT visits.user_id,
            't_visit'::text,
            visits.at,
            'v'::text || floor(EXTRACT(epoch FROM visits.at))::bigint,
            1
           FROM student.visits
          WHERE visits.audience = 'teacher'::text
        UNION ALL
         SELECT m.user_id,
            't_profile'::text,
            m.at,
            (m.source || '#'::text) || m.n,
            1
           FROM student.record_marks m
          WHERE m.live AND m.source ~~ 'f:%'::text
        UNION ALL
         SELECT leave_requests.teacher_id,
            't_record'::text,
            leave_requests.created_at,
            'leave:'::text || leave_requests.id,
            1
           FROM teacher_staff.leave_requests
        UNION ALL
         SELECT calendar_events.created_by,
            't_record'::text,
            calendar_events.created_at,
            'event:'::text || calendar_events.id,
            1
           FROM teacher_staff.calendar_events
          WHERE NOT COALESCE(calendar_events.is_observance, false) AND COALESCE(calendar_events.source, ''::text) <> 'google_holiday'::text
        UNION ALL
         SELECT qbank_sets.created_by,
            't_record'::text,
            qbank_sets.created_at,
            'paper:'::text || qbank_sets.id,
            1
           FROM teacher_staff.qbank_sets
        UNION ALL
         SELECT lesson_curricula.created_by,
            't_record'::text,
            lesson_curricula.created_at,
            'curriculum:'::text || lesson_curricula.id,
            1
           FROM teacher_staff.lesson_curricula
          WHERE lesson_curricula.forked_from_id IS NULL
        UNION ALL
         SELECT v.created_by,
            't_record'::text,
            v.created_at,
            v.ref,
            1
           FROM ( SELECT money.created_by,
                    money.created_at,
                    money.ref,
                    count(*) OVER (PARTITION BY money.created_by, (date_trunc('minute'::text, money.created_at))) AS together
                   FROM ( SELECT vouchers.created_by,
                            vouchers.created_at,
                            'voucher:'::text || vouchers.id AS ref
                           FROM accounts.vouchers
                          WHERE vouchers.tally_guid IS NULL
                        UNION ALL
                         SELECT bills.created_by,
                            bills.created_at,
                            'bill:'::text || bills.id
                           FROM accounts.bills
                          WHERE bills.voucher_id IS NULL) money) v
          WHERE v.together <= 5
        UNION ALL
         SELECT p.created_by,
            't_path_step'::text,
            min(p.published_at),
            s.value ->> 'material_id'::text,
            1
           FROM student.study_paths p
             CROSS JOIN LATERAL jsonb_array_elements(p.steps) s(value)
          WHERE p.published_at IS NOT NULL AND NOT p.archived
          GROUP BY p.created_by, (s.value ->> 'material_id'::text)
        ), valued AS (
         SELECT r.user_id,
            r.kind,
            r.at,
            r.ref,
            r.units * ru.xp AS xp,
            ru.daily_cap,
            (r.at AT TIME ZONE 'Asia/Dhaka'::text)::date AS day
           FROM raw r
             JOIN student.xp_rules ru ON ru.key = r.kind AND ru.audience = 'teacher'::text AND ru.active
             JOIN teacher_staff.app_users u ON u.user_id = r.user_id
        ), running AS (
         SELECT valued.user_id,
            valued.kind,
            valued.at,
            valued.ref,
            valued.xp,
            valued.daily_cap,
            valued.day,
            sum(valued.xp) OVER (PARTITION BY valued.user_id, valued.kind, valued.day ORDER BY valued.at, valued.ref) AS run
           FROM valued
        )
 SELECT running.user_id,
    running.kind,
        CASE
            WHEN running.daily_cap IS NULL THEN running.xp
            ELSE GREATEST(0::numeric, LEAST(running.xp, running.daily_cap - (running.run - running.xp)))
        END AS xp,
    running.at,
    running.ref
   FROM running;

CREATE OR REPLACE FUNCTION student.xp_detail(p_kind text, p_ref text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  elsif p_kind in ('t_material', 't_material_used', 'material_approved', 'material_studied_by_other', 't_path_step', 'path_step') then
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
end $function$;

notify pgrst, 'reload schema';
