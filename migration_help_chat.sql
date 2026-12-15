-- Help chat: a plain-language helper for signed-in teachers, staff, students and guardians.
-- New tables only (nothing existing is altered), created as the postgres role in schema public.
-- No access for anon / authenticated: only the portal servers (service key) read and write these.
--
--   help_kb    : the help topics the chat may use (plain language, screens and buttons only)
--   help_faq   : questions the chat has learned, with the saved answer
--   help_links : "people who asked this also asked that" (learned) and admin-made links
--   help_log   : every question asked, for admins to review
-- Settings live in public.ai_settings, key 'help_chat'.

create table if not exists public.help_kb (
  id         bigserial primary key,
  portal     text not null default 'both' check (portal in ('teachers','students','both')),
  topic      text not null,                       -- short name of the screen / feature
  body       text not null,                       -- plain-language explanation, steps written as menu names and buttons
  keywords   text not null default '',            -- extra words people use (English, Bangla, short forms)
  active     boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index if not exists help_kb_topic_idx on public.help_kb (portal, topic);

create table if not exists public.help_faq (
  id           bigserial primary key,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  portal       text not null default 'both' check (portal in ('teachers','students','both')),
  question     text not null,
  q_norm       text not null,                     -- lower-case words only, used for matching
  answer       text not null,
  source       text not null default 'ai' check (source in ('ai','admin')),
  status       text not null default 'auto' check (status in ('auto','approved','blocked')),
  ask_count    integer not null default 1,        -- how many times people asked this
  served_count integer not null default 0,        -- how many times the saved answer was shown without AI
  up           integer not null default 0,
  down         integer not null default 0,
  last_asked_at timestamptz not null default now()
);
create index if not exists help_faq_portal_idx on public.help_faq (portal, status);

create table if not exists public.help_links (
  from_id    bigint not null references public.help_faq(id) on delete cascade,
  to_id      bigint not null references public.help_faq(id) on delete cascade,
  strength   integer not null default 1,          -- how often to_id was asked right after from_id
  manual     boolean not null default false,      -- made by an admin
  hidden     boolean not null default false,      -- an admin removed it
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists help_links_from_idx on public.help_links (from_id, strength desc);

create table if not exists public.help_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  portal     text not null check (portal in ('teachers','students')),
  asker      text not null,                       -- 't:<staff id>' or 's:<student id>': the per-person limit, the person's own history, and the admin's full history view
  role_label text,                                -- Teacher / Admin / Student ... shown to admins
  session    text,                                -- random id of one chat window, to link follow-up questions
  question   text not null,
  answer     text,
  source     text not null check (source in ('faq','topic','ai','unknown','refused','limit','error')),
  faq_id     bigint references public.help_faq(id) on delete set null,
  score      numeric,
  rating     smallint,                            -- 1 helpful, -1 not helpful
  resolved   boolean not null default false       -- an admin dealt with an unanswered question
);
create index if not exists help_log_at_idx on public.help_log (at desc);
create index if not exists help_log_asker_idx on public.help_log (asker, at desc);
create index if not exists help_log_source_idx on public.help_log (source, resolved);

alter table public.help_kb    enable row level security;
alter table public.help_faq   enable row level security;
alter table public.help_links enable row level security;
alter table public.help_log   enable row level security;
revoke all on public.help_kb, public.help_faq, public.help_links, public.help_log from anon, authenticated;
revoke all on sequence public.help_kb_id_seq, public.help_faq_id_seq, public.help_log_id_seq from anon, authenticated;
grant all on public.help_kb, public.help_faq, public.help_links, public.help_log to service_role;
grant all on sequence public.help_kb_id_seq, public.help_faq_id_seq, public.help_log_id_seq to service_role;

insert into public.ai_settings (key, value) values
  ('help_chat', '{"enabled": true, "per_person_hour": 20, "ai_daily_cap": 400, "reuse_after": 2, "match_min": 0.78}'::jsonb)
on conflict (key) do nothing;

notify pgrst, 'reload schema';

-- A person can clear their own chat window; admins still keep the question log.
alter table public.help_log add column if not exists user_cleared boolean not null default false;
create index if not exists help_log_asker_id_idx on public.help_log (asker, id desc);
notify pgrst, 'reload schema';

-- Suggestions: ideas, complaints and feature requests people write in the chat, kept for admins to act on.
alter table public.help_log add column if not exists suggestion text;                    -- short summary of the idea
alter table public.help_log add column if not exists suggestion_status text
  check (suggestion_status in ('new','done','dismissed'));
alter table public.help_log drop constraint if exists help_log_source_check;
alter table public.help_log add constraint help_log_source_check
  check (source in ('faq','topic','ai','unknown','refused','limit','error','suggestion'));
create index if not exists help_log_sug_idx on public.help_log (suggestion_status, id desc) where suggestion is not null;
notify pgrst, 'reload schema';

-- Which AI wrote an answer (claude-haiku | gemini-flash).
alter table public.help_log add column if not exists ai_model text;
notify pgrst, 'reload schema';
