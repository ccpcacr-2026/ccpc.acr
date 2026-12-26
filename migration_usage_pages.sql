-- Usage history: which pages were opened, and when. Page names only, never their contents.
create table if not exists teacher_staff.usage_pages (
  id      bigint generated always as identity primary key,
  kind    text not null check (kind in ('staff', 'student')),
  user_id text not null,
  page    text not null,
  at      timestamptz not null default now()
);
create index if not exists usage_pages_user_idx on teacher_staff.usage_pages (kind, user_id, at desc);
create index if not exists usage_pages_time_idx on teacher_staff.usage_pages (kind, at);
alter table teacher_staff.usage_pages enable row level security;
revoke all on teacher_staff.usage_pages from public, anon, authenticated;
grant select, delete on teacher_staff.usage_pages to service_role;

-- Opening a page also counts as being active. The same page twice in a row is stored once per session.
create or replace function teacher_staff.usage_page(p_kind text, p_user text, p_page text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_page text := left(btrim(p_page), 80);
  v_since timestamptz;
  v_last record;
begin
  if v_page = '' or v_page is null then return; end if;
  perform teacher_staff.usage_touch(p_kind, p_user);
  select started_at into v_since from teacher_staff.usage_sessions
   where kind = p_kind and user_id = p_user order by last_seen_at desc limit 1;
  select page, at into v_last from teacher_staff.usage_pages
   where kind = p_kind and user_id = p_user order by at desc, id desc limit 1;
  if v_last.page is distinct from v_page or v_last.at < v_since then
    insert into teacher_staff.usage_pages (kind, user_id, page) values (p_kind, p_user, v_page);
  end if;
end $$;

-- The student portal reaches only the student schema.
create or replace function student.usage_page(p_student text, p_page text) returns void
language sql security definer set search_path = '' as $$
  select teacher_staff.usage_page('student', p_student, p_page)
$$;

create or replace function teacher_staff.usage_page_rows(p_kind text, p_from timestamptz, p_to timestamptz, p_user text default null)
returns table (user_id text, page text, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select u.user_id, u.page, u.at from teacher_staff.usage_pages u
   where u.kind = p_kind and u.at >= p_from and u.at < p_to and (p_user is null or u.user_id = p_user)
$$;

revoke all on function teacher_staff.usage_page(text, text, text), student.usage_page(text, text),
  teacher_staff.usage_page_rows(text, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function teacher_staff.usage_page(text, text, text), student.usage_page(text, text),
  teacher_staff.usage_page_rows(text, timestamptz, timestamptz, text) to service_role;
notify pgrst, 'reload schema';
