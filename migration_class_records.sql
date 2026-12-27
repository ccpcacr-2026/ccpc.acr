-- One row per student per finished session: where they were (class, section, roll) and their aggregated result.
create table if not exists student.class_records (
  id             bigint generated always as identity primary key,
  session        text not null,
  class          text not null,
  version        text not null default '',
  student_id     text not null,
  section        text,
  roll           text,
  name           text,
  total          numeric,
  gpa            numeric,
  gp             numeric,
  grade          text,
  merit_class    numeric,
  merit_section  numeric,
  working_days   numeric,
  present_days   numeric,
  subjects       jsonb not null default '[]'::jsonb,
  source_file    text,
  uploaded_by    text,
  uploaded_at    timestamptz not null default now(),
  unique (session, student_id)
);
create index if not exists class_records_student on student.class_records (student_id);
create index if not exists class_records_set on student.class_records (session, class, version);
alter table student.class_records enable row level security;
revoke all on student.class_records from anon, authenticated;
grant all on student.class_records to service_role;
notify pgrst, 'reload schema';
