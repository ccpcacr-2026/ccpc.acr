-- Gyany: remembers who has already been introduced, so the welcome card shows once per person (on any device).
-- Additive and safe to run twice. Only the server reads or writes it.
create table if not exists public.help_intro (
  asker   text primary key,                       -- 't:<staff id>' or 's:<student id>'
  seen_at timestamptz not null default now()
);
alter table public.help_intro enable row level security;
revoke all on public.help_intro from anon, authenticated;
grant all on public.help_intro to service_role;
notify pgrst, 'reload schema';
