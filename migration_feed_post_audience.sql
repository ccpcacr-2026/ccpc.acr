-- Who can see a newsfeed post. Default: everyone signed in (the whole CCPC).
-- Selective: { "mode": "selective", "classes": [{class, section}], "clubs": [{club_id, branch_id, label}], "staff": bool,
--              "people": [{id, name, sub}] }
-- Run as supabase_admin (feed_posts is owned by it). Safe to run again.
begin;
alter table teacher_staff.feed_posts add column if not exists audience jsonb not null default '{"mode":"ccpc"}'::jsonb;
commit;
notify pgrst, 'reload schema';
