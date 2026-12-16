-- Syllabus import: who imported which chapter, and what the chapter looked like before
-- (so an "add missing" or "replace" can be undone). Server-side access only.
create table if not exists public.syllabus_import_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id text not null,
  class_name text not null,
  version text,
  subject text not null,
  chapter text not null,
  action text not null,
  curriculum_id bigint,
  before jsonb
);
alter table public.syllabus_import_log enable row level security;
revoke all on public.syllabus_import_log from anon, authenticated;
grant select, insert on public.syllabus_import_log to service_role;
grant usage on sequence public.syllabus_import_log_id_seq to service_role;
notify pgrst, 'reload schema';
