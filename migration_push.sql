-- Phone alerts (web push). One row per phone/browser that agreed to receive them.
-- push_state holds the server's push keys and where the sender has got to in the notifications list.
-- Only the server (service key) can read or write both.
create table if not exists public.push_subscriptions (
  endpoint     text primary key,
  user_id      text not null,
  p256dh       text not null,
  auth         text not null,
  user_agent   text,
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz,
  fail_count   int not null default 0
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
create table if not exists public.push_state (
  id            int primary key default 1 check (id = 1),
  vapid_public  text,
  vapid_private text,
  notif_cursor  timestamptz not null default now(),
  dm_cursor     timestamptz not null default now(),
  sent_ids      jsonb not null default '[]'::jsonb
);
alter table public.push_subscriptions enable row level security;
alter table public.push_state enable row level security;
revoke all on public.push_subscriptions, public.push_state from anon, authenticated;
grant all on public.push_subscriptions, public.push_state to service_role;
notify pgrst, 'reload schema';
