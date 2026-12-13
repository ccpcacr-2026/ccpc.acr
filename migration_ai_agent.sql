-- AI agent panel: job queue between the portal (this app) and the worker that runs on the owner's PC.
-- New tables only (nothing existing is altered), created as the postgres role in schema public.
-- No access for anon / authenticated: only the server (service key) reads and writes these.

create table if not exists public.ai_settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_jobs (
  id            bigserial primary key,
  created_at    timestamptz not null default now(),
  requester     text not null,
  engine        text not null default 'claude' check (engine in ('claude')),   -- 'agy' is a later engine
  mode          text not null default 'ask'    check (mode in ('ask','change')),
  prompt        text not null check (length(prompt) between 3 and 4000),
  repos         text[] not null default array['teachers'],
  status        text not null default 'queued'
                check (status in ('queued','running','ready','failed','cancelled','approved','deployed','reverted')),
  progress      text,
  result        text,
  error         text,
  branch        text,
  changes       jsonb,          -- files changed per repo (change mode)
  screenshots   jsonb,          -- small images for review from a phone (change mode)
  started_at    timestamptz,
  finished_at   timestamptz,
  cancel_requested boolean not null default false
);
create index if not exists ai_jobs_status_idx on public.ai_jobs (status, id);
create index if not exists ai_jobs_requester_idx on public.ai_jobs (requester, id desc);

create table if not exists public.ai_job_events (
  id         bigserial primary key,
  job_id     bigint references public.ai_jobs(id) on delete cascade,
  at         timestamptz not null default now(),
  actor      text not null,        -- user id, 'worker' or 'system'
  kind       text not null,        -- created, claimed, progress, finished, cancelled, login_failed, ...
  detail     text
);
create index if not exists ai_job_events_job_idx on public.ai_job_events (job_id, id);

-- Only the portal server (service role) may touch these.
alter table public.ai_settings   enable row level security;
alter table public.ai_jobs       enable row level security;
alter table public.ai_job_events enable row level security;
revoke all on public.ai_settings, public.ai_jobs, public.ai_job_events from anon, authenticated;
revoke all on sequence public.ai_jobs_id_seq, public.ai_job_events_id_seq from anon, authenticated;
grant all on public.ai_settings, public.ai_jobs, public.ai_job_events to service_role;
grant all on sequence public.ai_jobs_id_seq, public.ai_job_events_id_seq to service_role;

-- Who may use the panel (user ids) and the daily request limit. Edit with SQL, never from the browser.
insert into public.ai_settings (key, value) values
  ('allowed_users', '["12019183"]'::jsonb),
  ('daily_limit',   '{"jobs": 10}'::jsonb)
on conflict (key) do nothing;

notify pgrst, 'reload schema';

-- Added with the floating chat: what page the person was on (view, title, visible control names), plus the last few chat turns.
alter table public.ai_jobs add column if not exists context text;
notify pgrst, 'reload schema';

-- Change mode: what was changed, the checks that ran, and the deploy / undo steps.
alter table public.ai_jobs
  add column if not exists commit_sha  text,
  add column if not exists diff        text,
  add column if not exists checks      jsonb,
  add column if not exists approved_at timestamptz,
  add column if not exists deployed_at timestamptz;
alter table public.ai_jobs drop constraint if exists ai_jobs_status_check;
alter table public.ai_jobs add constraint ai_jobs_status_check check (status in
  ('queued','running','ready','failed','cancelled','rejected','approved','deploying','deployed','revert_requested','reverting','reverted'));
notify pgrst, 'reload schema';

-- Which model answered (haiku | sonnet | opus); chosen per request in the chat, with a default per mode.
alter table public.ai_jobs add column if not exists model text;
notify pgrst, 'reload schema';
