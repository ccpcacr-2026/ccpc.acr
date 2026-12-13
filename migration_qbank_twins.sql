-- Bangla Version / English Version twins in the question bank.
-- One row links a Bangla question to its English translation, so a quiz can carry both and each
-- student reads the one for their section. New table only (nothing existing is altered), in schema
-- public because the postgres role cannot create objects in teacher_staff. No access for
-- anon / authenticated: only the server (service key) reads and writes it.

create table if not exists public.qbank_twins (
  id         bigserial primary key,
  bn_id      bigint not null unique,
  en_id      bigint not null unique,
  linked_by  text   not null default '',
  created_at timestamptz not null default now(),
  check (bn_id <> en_id)
);

alter table public.qbank_twins enable row level security;
revoke all on public.qbank_twins from anon, authenticated;
grant all on public.qbank_twins to service_role;
grant usage, select on sequence public.qbank_twins_id_seq to service_role;

notify pgrst, 'reload schema';
