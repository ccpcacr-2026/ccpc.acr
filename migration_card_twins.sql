-- Flashcards in two languages: a Bangla Version card and its English Version twin,
-- and each person's saved choice of which version to see. Additive; safe to run again.
-- Tables live in `public` (the student schema belongs to supabase_admin).

begin;

-- One row per pair. A card can be in one pair at most.
create table if not exists public.card_twins (
  id         bigint generated always as identity primary key,
  bn_id      bigint      not null unique,     -- student.submissions.id of the Bangla Version card
  en_id      bigint      not null unique,     -- student.submissions.id of the English Version card
  linked_by  text        not null default '',
  created_at timestamptz not null default now(),
  check (bn_id <> en_id)
);
alter table public.card_twins enable row level security;
revoke all on public.card_twins from public, anon, authenticated;
grant  all on public.card_twins to service_role;
grant usage, select on sequence public.card_twins_id_seq to service_role;

-- Which version a student or teacher wants to read. No row = their own (a student's
-- section version; for a teacher, both).
create table if not exists public.study_prefs (
  audience   text        not null check (audience in ('student', 'teacher')),
  user_id    text        not null,
  version    text        not null check (version in ('Bangla Version', 'English Version', 'Both')),
  updated_at timestamptz not null default now(),
  primary key (audience, user_id)
);
alter table public.study_prefs enable row level security;
revoke all on public.study_prefs from public, anon, authenticated;
grant  all on public.study_prefs to service_role;

notify pgrst, 'reload schema';

commit;
