-- Committee "sorters": members (besides the chairman / an Admin) who may triage
-- (sort) incoming committee cases -- pick the subtype and the handler.
-- Lives in public because teacher_staff.diary_committee_members is owned by
-- supabase_admin. Accessed with the service key only.
create table if not exists public.diary_committee_sorters (
  committee_id bigint not null,
  user_id text not null,
  set_by text,
  created_at timestamptz not null default now(),
  primary key (committee_id, user_id)
);
alter table public.diary_committee_sorters enable row level security;
grant all on public.diary_committee_sorters to service_role;
notify pgrst, 'reload schema';
