-- Newsfeed: tagging people (@name) in posts and comments, and polls. Additive only.
-- mentions: [{ id, name }] — people tagged; the body holds the plain text "@Name".
-- poll: { options: [{ id, text }], multiple: bool, closes_at: iso|null } — the question is the post body.

alter table teacher_staff.feed_posts    add column if not exists mentions jsonb not null default '[]'::jsonb;
alter table teacher_staff.feed_posts    add column if not exists poll     jsonb;
alter table teacher_staff.feed_comments add column if not exists mentions jsonb not null default '[]'::jsonb;

create table if not exists teacher_staff.feed_poll_votes (
  post_id     uuid not null references teacher_staff.feed_posts(id) on delete cascade,
  user_id     text not null,
  option_id   text not null,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id, option_id)
);
create index if not exists feed_poll_votes_post on teacher_staff.feed_poll_votes (post_id);

alter table teacher_staff.feed_poll_votes enable row level security;
revoke all on teacher_staff.feed_poll_votes from anon, authenticated;
grant select, insert, update, delete on teacher_staff.feed_poll_votes to service_role;

notify pgrst, 'reload schema';
