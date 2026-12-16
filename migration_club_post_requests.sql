-- Club posts written by members, waiting for a club teacher's approval. Once approved they become
-- ordinary rows in teacher_staff.club_notices. Server-side access only.
create table if not exists public.club_post_requests (
  id bigserial primary key,
  club_id bigint not null references teacher_staff.clubs(id) on delete cascade,
  branch_id bigint references teacher_staff.club_branches(id) on delete cascade,
  author_id text not null,
  message text not null,
  created_at timestamptz not null default now()
);
alter table public.club_post_requests enable row level security;
revoke all on public.club_post_requests from anon, authenticated;
revoke all on sequence public.club_post_requests_id_seq from anon, authenticated;
grant select, insert, update, delete on public.club_post_requests to service_role;
grant usage, select on sequence public.club_post_requests_id_seq to service_role;
notify pgrst, 'reload schema';
