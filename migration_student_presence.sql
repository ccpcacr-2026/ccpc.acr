-- Who is online right now (students). Each signed-in student portal tab checks in
-- every 2 minutes; the Admin server chip counts rows seen in the last 5 minutes.
-- One row per student, only the id and a time. Service key only (RLS on, no policy).
-- The grant is needed: without it the app's service key cannot read or write the table.
begin;
create table if not exists student.portal_presence (
  student_id   text primary key,
  last_seen_at timestamptz not null default now()
);
alter table student.portal_presence enable row level security;
create index if not exists portal_presence_seen_idx on student.portal_presence (last_seen_at);
grant select, insert, update on student.portal_presence to service_role;
commit;
