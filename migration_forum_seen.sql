-- When each member of staff last looked at each part of the forum, so the
-- segments can show how many posts are unread. Additive: safe to run twice.
begin;

create table if not exists teacher_staff.forum_seen (
  user_id text        not null,
  segment text        not null,          -- "<section>/<post type>", "*" for all of a section
  seen_at timestamptz not null default now(),
  primary key (user_id, segment)
);
alter table teacher_staff.forum_seen enable row level security;
revoke all on teacher_staff.forum_seen from public, anon, authenticated;
grant  all on teacher_staff.forum_seen to service_role;

notify pgrst, 'reload schema';
commit;
