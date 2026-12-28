-- One row of counts per class filter (idx = position in p_filters), counted exactly as
-- student.get_section_attendance_multi counts their total. For terminals that show classes one by one.
create or replace function student.get_section_attendance_each(p_filters jsonb)
returns table(idx int, total_count bigint, in_count bigint, out_count bigint)
language sql stable as $$
  with filters as (
    select (t.ord - 1)::int as idx, t.f->>'class' as cls, t.f->>'section' as sec, t.f->>'group' as grp, t.f->>'session' as ses
    from jsonb_array_elements(p_filters) with ordinality as t(f, ord)
  ),
  day as (select (now() at time zone 'Asia/Dhaka')::date as d),
  roster as (
    select distinct f.idx, s.student_id
    from filters f
    left join student.students_data s
      on s.class = f.cls and s.section = f.sec
     and (f.grp is null or s."group" = f.grp)
     and (f.ses is null or s.session = f.ses)
  ),
  resolved as (
    select r.idx, r.student_id,
      coalesce(ov.status, case when a.student_id is not null then 'present' else 'absent' end) as status,
      a.pass
    from roster r
    cross join day
    left join student.attendance_records a on a.student_id = r.student_id and a.date = day.d
    left join student.manual_attendance_overrides ov on ov.student_id = r.student_id and ov.date = day.d
  )
  select idx,
    count(distinct student_id),
    count(distinct student_id) filter (where status = 'present'),
    count(distinct student_id) filter (where pass->>'status' = 'out')
  from resolved group by idx order by idx;
$$;
revoke all on function student.get_section_attendance_each(jsonb) from public, anon, authenticated;
grant execute on function student.get_section_attendance_each(jsonb) to service_role;
notify pgrst, 'reload schema';
