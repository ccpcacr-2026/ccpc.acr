-- Lesson Distribution: partners agree before a plan counts; "partly shared" plans.
begin;
alter table teacher_staff.lesson_schedules drop constraint if exists lesson_schedules_scope_check;
alter table teacher_staff.lesson_schedules add constraint lesson_schedules_scope_check check (scope in ('shared', 'mine', 'split', 'partial'));
alter table teacher_staff.lesson_schedule_tracks drop constraint if exists lesson_schedule_tracks_scope_check;
alter table teacher_staff.lesson_schedule_tracks add constraint lesson_schedule_tracks_scope_check check (scope in ('shared', 'mine', 'split', 'partial'));

create table if not exists teacher_staff.lesson_plan_proposals (
  id bigint generated always as identity primary key,
  term_id bigint not null references teacher_staff.terms(id) on delete cascade,
  class_name text not null,
  subject_part text not null,
  payload jsonb not null,                        -- the planner form, built into a plan once everyone agrees
  summary jsonb not null,                        -- what the partners are asked to accept
  proposed_by text not null,
  approvals jsonb not null default '{}'::jsonb,  -- {teacher_id: {at, by, by_name, note}}
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  decided_by text,
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists lesson_plan_proposals_one_open on teacher_staff.lesson_plan_proposals (term_id, class_name, subject_part) where status = 'pending';
alter table teacher_staff.lesson_plan_proposals enable row level security;
revoke all on teacher_staff.lesson_plan_proposals from public, anon, authenticated;
grant all on teacher_staff.lesson_plan_proposals to service_role;
grant usage, select on all sequences in schema teacher_staff to service_role;
commit;
notify pgrst, 'reload schema';
