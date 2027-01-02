-- Permanent adjustments: a class of one teacher goes to another teacher every week until somebody stops it.
-- Each day that is made ready gets a normal adjustment row from every active entry of its weekday (routine_adjustments.permanent_id).
begin;
create table if not exists teacher_staff.permanent_adjustments (
  id             bigint generated always as identity primary key,
  section        text not null,                -- the board's section: school, or college (with honours)
  class_name     text not null,
  day_of_week    smallint not null check (day_of_week between 0 and 6),
  period_label   text not null,
  subject        text,
  from_shortname text not null,
  to_shortname   text not null,
  started_on     date not null,
  created_by     text,
  created_at     timestamptz not null default now(),
  stopped_at     timestamptz,
  stopped_by     text
);
-- one active entry for a teacher's class in a period
create unique index if not exists permanent_adjustments_one_active
  on teacher_staff.permanent_adjustments (section, day_of_week, period_label, lower(from_shortname), class_name) where stopped_at is null;
alter table teacher_staff.permanent_adjustments enable row level security;
revoke all on teacher_staff.permanent_adjustments from anon, authenticated;
grant select, insert, update, delete on teacher_staff.permanent_adjustments to service_role;
alter table teacher_staff.routine_adjustments
  add column if not exists permanent_id bigint references teacher_staff.permanent_adjustments(id) on delete set null;
create index if not exists routine_adjustments_permanent on teacher_staff.routine_adjustments (permanent_id) where permanent_id is not null;
commit;
notify pgrst, 'reload schema';
