-- Newsfeed shared by the staff portal and the student portal. New tables only.
-- user ids follow the Forum's convention: staff = app_users.user_id, students = 'student:' || student_id.
-- Both portals reach these through their own API with the service key; nothing is granted to anon/authenticated.

create table if not exists teacher_staff.feed_posts (
  id             uuid primary key default gen_random_uuid(),
  author_id      text not null,
  author_kind    text not null check (author_kind in ('staff','student')),
  body           text not null default '',
  photos         jsonb not null default '[]'::jsonb,   -- paths in the private 'feed' bucket
  video_path     text,                                 -- path in the private 'feed' bucket
  share_of       uuid references teacher_staff.feed_posts(id) on delete set null,
  is_share       boolean not null default false,
  status         text not null default 'pending' check (status in ('pending','approved','rejected')),
  reject_reason  text,
  reviewed_by    text,
  reviewed_at    timestamptz,
  is_public      boolean not null default false,
  is_pinned      boolean not null default false,
  forum_id       uuid unique,                          -- set on posts copied over from the old Forum
  edited_at      timestamptz,
  published_at   timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists feed_posts_published on teacher_staff.feed_posts (published_at desc) where status = 'approved';
create index if not exists feed_posts_author on teacher_staff.feed_posts (author_id, created_at desc);
create index if not exists feed_posts_pending on teacher_staff.feed_posts (created_at) where status = 'pending';

create table if not exists teacher_staff.feed_reactions (
  post_id     uuid not null references teacher_staff.feed_posts(id) on delete cascade,
  user_id     text not null,
  kind        text not null check (kind in ('like','love','haha','wow','sad','clap')),
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists teacher_staff.feed_comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references teacher_staff.feed_posts(id) on delete cascade,
  parent_id   uuid references teacher_staff.feed_comments(id) on delete cascade,
  author_id   text not null,
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists feed_comments_post on teacher_staff.feed_comments (post_id, created_at);

create table if not exists teacher_staff.feed_saves (
  post_id     uuid not null references teacher_staff.feed_posts(id) on delete cascade,
  user_id     text not null,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists feed_saves_user on teacher_staff.feed_saves (user_id, created_at desc);

create table if not exists teacher_staff.feed_reports (
  id           uuid primary key default gen_random_uuid(),
  post_id      uuid not null references teacher_staff.feed_posts(id) on delete cascade,
  comment_id   uuid references teacher_staff.feed_comments(id) on delete cascade,
  reporter_id  text not null,
  reason       text not null default '',
  status       text not null default 'open' check (status in ('open','closed')),
  created_at   timestamptz not null default now()
);
create index if not exists feed_reports_open on teacher_staff.feed_reports (created_at desc) where status = 'open';

create table if not exists teacher_staff.feed_profiles (
  user_id     text primary key,
  bio         text not null default '',
  cover_path  text,
  about       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists teacher_staff.feed_blocks (
  user_id     text primary key,
  blocked_by  text not null,
  reason      text not null default '',
  created_at  timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['feed_posts','feed_reactions','feed_comments','feed_saves','feed_reports','feed_profiles','feed_blocks'] loop
    execute format('alter table teacher_staff.%I enable row level security', t);
    execute format('revoke all on teacher_staff.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on teacher_staff.%I to service_role', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
