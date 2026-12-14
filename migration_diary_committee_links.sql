-- Links an Administration committee (teacher_staff.committee_groups) to its
-- Diary committee (teacher_staff.diary_committees). Administration stays the
-- place committees and their members are managed; the Diary mirrors them.
-- In public because the diary_* tables are owned by supabase_admin.
create table if not exists public.diary_committee_links (
  group_id integer primary key,
  diary_committee_id bigint not null unique,
  created_at timestamptz not null default now()
);
alter table public.diary_committee_links enable row level security;
grant all on public.diary_committee_links to service_role;
notify pgrst, 'reload schema';
