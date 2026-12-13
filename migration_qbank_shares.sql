-- Share bank questions with named teachers (besides "all teachers", which stays
-- the is_shared flag on the question). Additive; lives in public because the
-- teacher_staff schema belongs to supabase_admin.
create table if not exists public.qbank_shares (
  question_id bigint not null,
  teacher_id  text   not null,
  shared_by   text,
  created_at  timestamptz not null default now(),
  primary key (question_id, teacher_id)
);
create index if not exists qbank_shares_teacher_idx on public.qbank_shares (teacher_id);
alter table public.qbank_shares enable row level security;
revoke all on public.qbank_shares from anon, authenticated;
grant all on public.qbank_shares to service_role;
notify pgrst, 'reload schema';
