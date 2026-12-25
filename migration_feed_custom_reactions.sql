-- Newsfeed: any emoji can be a reaction (typed from the keyboard), not only the six named ones.
-- The server (lib/feed-core.mjs reactionKind) accepts exactly one emoji or one of the six names; this only widens the column check.
-- Existing rows (like, love) are untouched. Run as supabase_admin (the table owner).
begin;
alter table teacher_staff.feed_reactions drop constraint if exists feed_reactions_kind_check;
alter table teacher_staff.feed_reactions add constraint feed_reactions_kind_check check (char_length(kind) between 1 and 16);
commit;
