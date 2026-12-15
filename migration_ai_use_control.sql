-- Control of AI use: a record of lesson-plan AI drafts (the old log table never existed) and per-person rules.
-- New tables only, created as the postgres role in schema public. Only the portal servers (service key) use them.
--   ai_usage      : one row per lesson-plan AI draft (who, which AI, worked or not). Chat questions stay in help_log.
--   ai_user_rules : an Admin's personal settings for one person: block the AI, or change their daily/hourly limit.
-- Default limits live in public.ai_settings, key 'ai_use' ({"lesson_per_day": 20}); the chat's hourly limit is in key 'help_chat'.

create table if not exists public.ai_usage (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  feature    text not null default 'lesson' check (feature in ('lesson')),
  asker      text not null,                    -- 't:<staff id>'
  model      text,
  ok         boolean not null default true,
  error      text,
  class_name text,
  subject    text,
  chapter    text
);
create index if not exists ai_usage_asker_idx on public.ai_usage (asker, at desc);
create index if not exists ai_usage_at_idx on public.ai_usage (at desc);

create table if not exists public.ai_user_rules (
  asker          text primary key,             -- 't:<staff id>' or 's:<student id>'
  chat_ai_blocked boolean not null default false,   -- no AI answers in the help chat (saved answers and help topics still work)
  chat_per_hour  integer check (chat_per_hour is null or chat_per_hour between 0 and 500),
  lesson_blocked boolean not null default false,    -- no AI lesson-plan drafts
  lesson_per_day integer check (lesson_per_day is null or lesson_per_day between 0 and 500),
  note           text,
  updated_at     timestamptz not null default now(),
  updated_by     text
);

alter table public.ai_usage      enable row level security;
alter table public.ai_user_rules enable row level security;
revoke all on public.ai_usage, public.ai_user_rules from anon, authenticated;
revoke all on sequence public.ai_usage_id_seq from anon, authenticated;
grant all on public.ai_usage, public.ai_user_rules to service_role;
grant all on sequence public.ai_usage_id_seq to service_role;

insert into public.ai_settings (key, value) values ('ai_use', '{"lesson_per_day": 20}'::jsonb) on conflict (key) do nothing;
notify pgrst, 'reload schema';
