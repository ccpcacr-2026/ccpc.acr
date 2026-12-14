-- Leaderboards that show the top 100 (was 10 for students, 20 for teachers) and,
-- when the viewer is further down, their own row at the end ("me_row").
-- Also: board_badges() gives the badge numbers for a list of people in one call,
-- so each row of the board can show a crown and badges.
-- New functions live in `public` (the old ones are owned by supabase_admin and
-- stay as they are). Additive; safe to run again.

begin;

create or replace function public.study_leaderboard(p_student text, p_scope text, p_month boolean, p_limit int default 100)
returns jsonb language plpgsql stable set search_path = '' set plan_cache_mode = force_custom_plan as $$
begin
  return (
  with m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since),
  tot as (
    select e.student_id, sum(e.xp) as xp from student.xp_entries e, m
    where not p_month or e.at >= m.since group by e.student_id
  ),
  ranked as (
    select p.*, greatest(coalesce(t.xp, 0), 0) as xp,
           rank() over (order by greatest(coalesce(t.xp, 0), 0) desc) as place
    from student.xp_pool(p_student, p_scope) p left join tot t on t.student_id = p.student_id
  ),
  shown as (select * from ranked where xp > 0 order by place, student_name, student_id limit greatest(p_limit, 1)),
  row_json as (
    select r.student_id, jsonb_build_object('place', r.place, 'xp', r.xp, 'name', r.student_name, 'class', r.class, 'section', r.section,
             'roll', (select s.roll from student.students_data s where s.student_id = r.student_id limit 1),
             'photo', r.photo, 'me', r.student_id = p_student, 'uid', r.student_id) as j
    from ranked r
  )
  select jsonb_build_object(
    'size', (select count(*) from ranked),
    'me', (select jsonb_build_object('place', place, 'xp', xp) from ranked where student_id = p_student),
    'wing', (select student.xp_wing(class) from ranked where student_id = p_student),
    'top', (select coalesce(jsonb_agg(rj.j order by s.place, s.student_name, s.student_id), '[]'::jsonb)
            from shown s join row_json rj on rj.student_id = s.student_id),
    'me_row', (select rj.j from row_json rj where rj.student_id = p_student
               and not exists (select 1 from shown s where s.student_id = p_student))
  )
  );
end $$;

create or replace function public.staff_leaderboard(p_user text, p_month boolean, p_limit int default 100)
returns jsonb language sql stable set search_path = '' as $$
  with m as (select (date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka') as since),
  tot as (
    select e.user_id, sum(e.xp) as xp from teacher_staff.xp_entries e, m
    where not p_month or e.at >= m.since group by e.user_id
  ),
  ranked as (
    select t.user_id, t.name, t.about, t.photo_url, coalesce(tot.xp, 0) as xp,
           rank() over (order by coalesce(tot.xp, 0) desc) as place
    from teacher_staff.xp_teachers t left join tot on tot.user_id = t.user_id
  ),
  shown as (select * from ranked where xp > 0 order by place, name, user_id limit greatest(p_limit, 1)),
  row_json as (
    select r.user_id, jsonb_build_object('place', r.place, 'xp', r.xp, 'name', r.name, 'about', r.about,
             'photo', r.photo_url, 'me', r.user_id = p_user, 'uid', r.user_id) as j
    from ranked r
  )
  select jsonb_build_object(
    'count', (select count(*) from ranked),
    'me', (select jsonb_build_object('place', place, 'xp', xp) from ranked where user_id = p_user),
    'top', (select coalesce(jsonb_agg(rj.j order by s.place, s.name, s.user_id), '[]'::jsonb)
            from shown s join row_json rj on rj.user_id = s.user_id),
    'me_row', (select rj.j from row_json rj where rj.user_id = p_user
               and not exists (select 1 from shown s where s.user_id = p_user))
  );
$$;

-- Badge numbers for many people at once: { crowns: [...], rows: { id: { stats, tracks, awards } } }
create or replace function public.board_badges(p_audience text, p_ids text[])
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_ids text[] := (select coalesce(array_agg(distinct x), '{}') from unnest(p_ids) x limit 200);
  v_rows jsonb := '{}'::jsonb;
  v_crowns jsonb := '[]'::jsonb;
  v_id text; v_stats jsonb; v_extra jsonb;
begin
  if p_audience not in ('student', 'teacher') then return jsonb_build_object('crowns', '[]'::jsonb, 'rows', '{}'::jsonb); end if;
  foreach v_id in array v_ids loop
    v_stats := case when p_audience = 'student' then student.badge_stats(v_id) else teacher_staff.badge_stats(v_id) end;
    v_extra := student.badge_extra(p_audience, v_id);
    v_crowns := coalesce(v_extra -> 'crowns', v_crowns);
    v_rows := v_rows || jsonb_build_object(v_id, jsonb_build_object(
      'stats', v_stats, 'tracks', coalesce(v_extra -> 'tracks', '[]'::jsonb), 'awards', coalesce(v_extra -> 'awards', '[]'::jsonb)));
  end loop;
  return jsonb_build_object('crowns', v_crowns, 'rows', v_rows);
end $$;

revoke all on function public.study_leaderboard(text, text, boolean, int), public.staff_leaderboard(text, boolean, int),
  public.board_badges(text, text[]) from public, anon, authenticated;
grant execute on function public.study_leaderboard(text, text, boolean, int), public.staff_leaderboard(text, boolean, int),
  public.board_badges(text, text[]) to service_role;

notify pgrst, 'reload schema';

commit;
