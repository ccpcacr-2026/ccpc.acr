-- "View as a user": every time an Admin opens the portal as another person
-- (staff or student) one row is written here, so there is always a record of
-- who looked at whose account, when, and whether editing was switched on.
-- Only the server (service key) can read or write it.
create table if not exists public.view_as_log (
  id            bigserial primary key,
  admin_id      text not null,
  target_id     text not null,
  target_portal text not null check (target_portal in ('staff','student')),
  target_name   text,
  mode          text not null default 'view' check (mode in ('view','edit')),
  started_at    timestamptz not null default now(),
  edit_at       timestamptz,
  ended_at      timestamptz
);
create index if not exists view_as_log_started_idx on public.view_as_log (started_at desc);
alter table public.view_as_log enable row level security;
revoke all on public.view_as_log from anon, authenticated;
grant all on public.view_as_log to service_role;
grant usage, select on sequence public.view_as_log_id_seq to service_role;
notify pgrst, 'reload schema';
