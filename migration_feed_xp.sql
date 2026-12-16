-- XP for Newsfeed activity (students and teachers). Run as supabase_admin: the XP views belong to it.
--   Post (once it is on the feed) 2, react 1, comment 1, reply 1, send a public post's link outside 2.
--   One reward per post (or per comment replied to), none for your own post, at most 10 XP a day of each kind.
--   Amounts and daily limits are rows in student.xp_rules and can be changed there.
-- Nothing is deleted: it adds 10 rules and one view, and adds that view to the two XP totals.
begin;

insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort)
select * from (values
  ('feed_post',      'student', 'Post on the Newsfeed',               2, 10, true, 60),
  ('feed_react',     'student', 'React to a Newsfeed post',           1, 10, true, 61),
  ('feed_comment',   'student', 'Comment on a Newsfeed post',         1, 10, true, 62),
  ('feed_reply',     'student', 'Reply to a Newsfeed comment',        1, 10, true, 63),
  ('feed_share',     'student', 'Send a public post outside by link', 2, 10, true, 64),
  ('t_feed_post',    'teacher', 'Post on the Newsfeed',               2, 10, true, 60),
  ('t_feed_react',   'teacher', 'React to a Newsfeed post',           1, 10, true, 61),
  ('t_feed_comment', 'teacher', 'Comment on a Newsfeed post',         1, 10, true, 62),
  ('t_feed_reply',   'teacher', 'Reply to a Newsfeed comment',        1, 10, true, 63),
  ('t_feed_share',   'teacher', 'Send a public post outside by link', 2, 10, true, 64)
) as v(key, audience, label, xp, daily_cap, active, sort)
where not exists (select 1 from student.xp_rules r where r.key = v.key);

create or replace view teacher_staff.xp_feed as
with raw as (
  select p.author_id as user_id, 'post' as what, p.published_at as at, p.id::text as ref
    from teacher_staff.feed_posts p
   where p.status = 'approved' and p.published_at is not null and p.forum_id is null and not p.is_share
  union all
  select r.user_id, 'react', r.created_at, r.post_id::text
    from teacher_staff.feed_reactions r join teacher_staff.feed_posts p on p.id = r.post_id
   where p.status = 'approved' and p.author_id <> r.user_id
  union all
  select c.author_id, 'comment', min(c.created_at), c.post_id::text
    from teacher_staff.feed_comments c join teacher_staff.feed_posts p on p.id = c.post_id
   where c.parent_id is null and p.status = 'approved' and p.author_id <> c.author_id
   group by c.author_id, c.post_id
  union all
  select c.author_id, 'reply', min(c.created_at), c.parent_id::text
    from teacher_staff.feed_comments c join teacher_staff.feed_comments up on up.id = c.parent_id
   where up.author_id <> c.author_id
   group by c.author_id, c.parent_id
  union all
  select f.user_id, 'share', e.value::timestamptz, e.key
    from teacher_staff.feed_profiles f, jsonb_each_text(f.about -> '_shares') e
   where jsonb_typeof(f.about -> '_shares') = 'object' and e.value ~ '^\d{4}-\d{2}-\d{2}T'
), valued as (
  select r.user_id, ru.key as kind, r.at, r.ref, ru.xp::numeric as xp, ru.daily_cap,
         (r.at at time zone 'Asia/Dhaka')::date as day
    from raw r
    join student.xp_rules ru on ru.active
     and ru.key = case when r.user_id like 'student:%' then 'feed_' else 't_feed_' end || r.what
     and ru.audience = case when r.user_id like 'student:%' then 'student' else 'teacher' end
), running as (
  select v.*, sum(v.xp) over (partition by v.user_id, v.kind, v.day order by v.at, v.ref) as run from valued v
)
select user_id, kind,
       case when daily_cap is null then xp else greatest(0::numeric, least(xp, daily_cap - (run - xp))) end as xp,
       at, ref
  from running;
revoke all on teacher_staff.xp_feed from public, anon, authenticated;
grant select on teacher_staff.xp_feed to service_role;

create or replace view teacher_staff.xp_entries as
 select user_id, kind, xp, at, ref from teacher_staff.xp_entries_base
 union all
 select r.created_by as user_id, 't_challenge'::text as kind, ru.xp, c.decided_at as at, c.id::text as ref
   from student.challenges c
   join student.challenge_rounds r on r.id = c.round_id
   join student.xp_rules ru on ru.key = 't_challenge'::text and ru.audience = 'teacher'::text and ru.active
   join teacher_staff.app_users u on u.user_id = r.created_by
  where c.status = 'done'::text and c.decided_at is not null
 union all
 select f.user_id, f.kind, f.xp, f.at, f.ref
   from teacher_staff.xp_feed f
   join teacher_staff.app_users u on u.user_id = f.user_id;

create or replace view student.xp_entries as
 SELECT b.student_id,
    b.kind,
    b.xp,
    b.at,
    b.ref
   FROM student.xp_entries_base b
  WHERE NOT (b.kind = 'exam'::text AND (EXISTS ( SELECT 1
           FROM student.quizzes q
          WHERE q.id::text = b.ref AND q.kind = 'duel'::text)))
 union all
 select substr(f.user_id, 9), f.kind, f.xp, f.at, f.ref
   from teacher_staff.xp_feed f
  where f.user_id like 'student:%';

commit;
notify pgrst, 'reload schema';
