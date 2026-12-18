-- XP for the adjusted (substitute) teacher who marks a lesson as taught. Run as supabase_admin: the XP views belong to it.
--   15 XP for each lesson marked as taught, once per class and period (the table allows one mark per teacher per period).
--   If the subject teacher, Cord, VP or Admin rejects the mark, the row stays but is not counted, so the XP goes away.
--   The amount is a row in student.xp_rules (key t_adjust_taught) and can be changed there.
-- Nothing is deleted: it adds 1 rule and 1 view, and adds that view to the teachers' XP total.
begin;

insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort)
select 't_adjust_taught', 'teacher', 'Taught an adjusted class and marked the lesson', 15, null, true, 70
where not exists (select 1 from student.xp_rules r where r.key = 't_adjust_taught');

create or replace view teacher_staff.xp_adjust_taught as
select m.marked_by as user_id, 't_adjust_taught'::text as kind, ru.xp::numeric as xp, m.created_at as at, m.id::text as ref
  from teacher_staff.lesson_taught_marks m
  join student.xp_rules ru on ru.key = 't_adjust_taught' and ru.audience = 'teacher' and ru.active
 where m.status = 'confirmed';
revoke all on teacher_staff.xp_adjust_taught from public, anon, authenticated;
grant select on teacher_staff.xp_adjust_taught to service_role;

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
   join teacher_staff.app_users u on u.user_id = a.user_id;

commit;
notify pgrst, 'reload schema';
