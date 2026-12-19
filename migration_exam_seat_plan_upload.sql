-- Exam seat plan uploaded with the exam routine (third Excel sheet): who sits where. Additive, nothing is deleted.
create table if not exists teacher_staff.exam_seat_plan (
  id           bigint generated always as identity primary key,
  set_id       bigint not null references teacher_staff.exam_routine_sets(id) on delete cascade,
  class_name   text not null,
  roll         text not null,
  student_name text,
  room         text,
  seat_no      text
);
create index if not exists exam_seat_plan_set_idx on teacher_staff.exam_seat_plan (set_id, class_name, roll);
alter table teacher_staff.exam_seat_plan enable row level security;
revoke all on teacher_staff.exam_seat_plan from public, anon, authenticated;
grant select, insert, update, delete on teacher_staff.exam_seat_plan to service_role;
-- the invigilator's full name, so students can see who is in their exam room
alter table teacher_staff.exam_invigilation add column if not exists teacher_name text;
notify pgrst, 'reload schema';
