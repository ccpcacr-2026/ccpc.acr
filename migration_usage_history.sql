-- Usage history: who used a portal, from when to when. One row per sitting.
-- Fed by the "I'm online" writes the portals already make every 2 minutes
-- (teacher_staff.app_users.last_active and student.portal_presence), so neither portal
-- needs to send anything new. A gap of more than 5 minutes starts a new session.
create table if not exists teacher_staff.usage_sessions (
  id           bigint generated always as identity primary key,
  kind         text not null check (kind in ('staff', 'student')),
  user_id      text not null,
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists usage_sessions_user_idx on teacher_staff.usage_sessions (kind, user_id, last_seen_at desc);
create index if not exists usage_sessions_time_idx on teacher_staff.usage_sessions (kind, started_at);
alter table teacher_staff.usage_sessions enable row level security;
revoke all on teacher_staff.usage_sessions from public, anon, authenticated;
grant select, delete on teacher_staff.usage_sessions to service_role;

create or replace function teacher_staff.usage_touch(p_kind text, p_user text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('usage:' || p_kind || ':' || p_user));
  update teacher_staff.usage_sessions set last_seen_at = now()
   where id = (select id from teacher_staff.usage_sessions
                where kind = p_kind and user_id = p_user and last_seen_at > now() - interval '5 minutes'
                order by last_seen_at desc limit 1);
  if not found then
    insert into teacher_staff.usage_sessions (kind, user_id) values (p_kind, p_user);
  end if;
end $$;

-- Recording history must never break the write it rides on.
create or replace function teacher_staff.usage_from_staff() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin perform teacher_staff.usage_touch('staff', new.user_id::text); exception when others then null; end;
  return null;
end $$;

create or replace function teacher_staff.usage_from_student() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin perform teacher_staff.usage_touch('student', new.student_id::text); exception when others then null; end;
  return null;
end $$;

drop trigger if exists usage_history on teacher_staff.app_users;
create trigger usage_history after update of last_active on teacher_staff.app_users
  for each row when (new.last_active is distinct from old.last_active)
  execute function teacher_staff.usage_from_staff();

drop trigger if exists usage_history on student.portal_presence;
create trigger usage_history after insert or update on student.portal_presence
  for each row execute function teacher_staff.usage_from_student();

-- Sessions in a period with names. Staff sign-ins from before session tracking began are
-- listed too, with no end time.
create or replace function teacher_staff.usage_rows(p_kind text, p_from timestamptz, p_to timestamptz, p_user text default null)
returns table (user_id text, name text, info text, started_at timestamptz, ended_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with s as (
    select u.user_id, u.started_at, u.last_seen_at as ended_at
      from teacher_staff.usage_sessions u
     where u.kind = p_kind and u.started_at >= p_from and u.started_at < p_to and (p_user is null or u.user_id = p_user)
    union all
    select v.user_id::text, v.visited_at, null::timestamptz
      from teacher_staff.portal_visit_log v
     where p_kind = 'staff' and v.visited_at >= p_from and v.visited_at < p_to and (p_user is null or v.user_id::text = p_user)
       and v.visited_at < coalesce((select min(x.started_at) from teacher_staff.usage_sessions x where x.kind = 'staff'), 'infinity'::timestamptz)
  )
  select s.user_id,
         coalesce(case when p_kind = 'staff'
                       then (select p.full_name::text from teacher_staff.users_profile p where p.teacher_id::text = s.user_id limit 1)
                       else (select d.student_name::text from student.students_data d where d.student_id::text = s.user_id limit 1) end, s.user_id),
         coalesce(case when p_kind = 'staff'
                       then (select p.designation::text from teacher_staff.users_profile p where p.teacher_id::text = s.user_id limit 1)
                       else (select concat_ws(' · ', d.class::text, d.section::text, 'Roll ' || d.roll::text)
                               from student.students_data d where d.student_id::text = s.user_id limit 1) end, ''),
         s.started_at, s.ended_at
    from s
$$;

-- One row per person for the period.
create or replace function teacher_staff.usage_summary(p_kind text, p_from timestamptz, p_to timestamptz)
returns table (user_id text, name text, info text, sessions bigint, seconds bigint, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.user_id, max(r.name), max(r.info), count(*),
         coalesce(sum(extract(epoch from (r.ended_at - r.started_at))), 0)::bigint,
         max(coalesce(r.ended_at, r.started_at))
    from teacher_staff.usage_rows(p_kind, p_from, p_to) r
   group by r.user_id
$$;

revoke all on function teacher_staff.usage_touch(text, text), teacher_staff.usage_from_staff(), teacher_staff.usage_from_student(),
  teacher_staff.usage_rows(text, timestamptz, timestamptz, text), teacher_staff.usage_summary(text, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function teacher_staff.usage_rows(text, timestamptz, timestamptz, text),
  teacher_staff.usage_summary(text, timestamptz, timestamptz) to service_role;
notify pgrst, 'reload schema';
