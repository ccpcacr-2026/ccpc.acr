-- Who is online right now (students). Each signed-in student portal tab checks in
-- every 2 minutes; the Admin server chip counts rows seen in the last 5 minutes.
-- One row per student, only the id and a time. Service key only (RLS on, no policy).
begin;
create table if not exists student.portal_presence (
  student_id   text primary key,
  last_seen_at timestamptz not null default now()
);
alter table student.portal_presence enable row level security;
create index if not exists portal_presence_seen_idx on student.portal_presence (last_seen_at);
commit;
