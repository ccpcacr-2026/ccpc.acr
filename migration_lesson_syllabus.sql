-- Lesson Distribution: an approved syllabus per class and subject, its approvers, and partners' lesson claims.
begin;
create table if not exists teacher_staff.lesson_syllabi (
  id bigint generated always as identity primary key,
  calendar_id bigint not null references teacher_staff.term_calendars(id) on delete cascade,
  grade text not null,
  subject_key text not null,
  subject_part text not null,
  session text,
  link_id bigint references teacher_staff.lesson_subject_links(id) on delete set null,
  items jsonb not null default '[]'::jsonb,      -- the version being worked on
  approved jsonb,                                -- the last approved version: what plans use
  status text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'returned')),
  note text,
  submitted_by text, submitted_at timestamptz,
  decided_by text, decided_at timestamptz,
  updated_by text, updated_at timestamptz not null default now(),
  unique (calendar_id, grade, subject_key)
);
create table if not exists teacher_staff.lesson_approvers (
  grade text not null,
  user_id text not null,
  primary key (grade, user_id)
);
create table if not exists teacher_staff.lesson_claims (
  id bigint generated always as identity primary key,
  term_id bigint not null references teacher_staff.terms(id) on delete cascade,
  class_name text not null,
  subject_part text not null,
  teacher_id text not null,
  lesson text not null,                          -- chapter id : lesson number
  unique (term_id, class_name, subject_part, teacher_id, lesson)
);
alter table teacher_staff.lesson_syllabi enable row level security;
alter table teacher_staff.lesson_approvers enable row level security;
alter table teacher_staff.lesson_claims enable row level security;
revoke all on teacher_staff.lesson_syllabi, teacher_staff.lesson_approvers, teacher_staff.lesson_claims from public, anon, authenticated;
grant all on teacher_staff.lesson_syllabi, teacher_staff.lesson_approvers, teacher_staff.lesson_claims to service_role;
grant usage, select on all sequences in schema teacher_staff to service_role;
commit;
notify pgrst, 'reload schema';
