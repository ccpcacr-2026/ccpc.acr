-- Gyanix earned from XP: 100 XP = 1 Gyanix (the school can change the rate in Rewards -> Settings).
--   student.reward_settings.xp_per_gyanix   how many XP make one Gyanix (default 100)
--   student.gyanix()                        earned = whole Gyanix from XP (rounded down), plus stars, minus spending
-- Badge-star Gyanix and prices are already in Gyanix, so they are not divided. XP itself is never changed.
-- Additive and safe to run more than once. Run after migration_rewards.sql and migration_five_stars.sql.

begin;

alter table student.reward_settings
  add column if not exists xp_per_gyanix int not null default 100 check (xp_per_gyanix between 1 and 100000);

create or replace function student.gyanix(p_student text) returns jsonb
language sql stable set search_path = '' as $$
  with cfg as (
    select coalesce((select xp_per_gyanix from student.reward_settings where id), 100) as per,
           coalesce((select earn_from from student.reward_settings where id), '-infinity'::timestamptz) as since
  ), e as (
    select floor(greatest(coalesce(sum(x.xp), 0), 0) / (select per from cfg))::bigint as earned
    from student.xp_entries x
    where x.student_id = p_student and x.at >= (select since from cfg)
  ), g as (
    select coalesce(sum(amount), 0)::bigint as stars from student.gyanix_grants where student_id = p_student
  ), s as (
    select coalesce(sum(price), 0)::bigint as spent
    from student.reward_orders where student_id = p_student and status in ('pending', 'fulfilled')
  )
  select jsonb_build_object('earned', e.earned, 'stars', g.stars, 'spent', s.spent,
                            'balance', greatest(e.earned + g.stars - s.spent, 0))
  from e, g, s;
$$;
revoke all on function student.gyanix(text) from public, anon, authenticated;
grant  execute on function student.gyanix(text) to service_role;

notify pgrst, 'reload schema';

commit;
