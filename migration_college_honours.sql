-- College and Honours share one adjustment day (stored as 'college'); Honours slots must see its absences,
-- covers and postponements when class XP is counted.
create or replace function teacher_staff.board_section(p text) returns text
language sql immutable as $$ select case when p = 'honours' then 'college' else p end $$;
grant execute on function teacher_staff.board_section(text) to service_role;

do $$
declare src text := pg_get_functiondef('teacher_staff.regular_class_rows(date,date)'::regprocedure);
begin
  if position('board_section' in src) > 0 then return; end if;
  src := replace(src, 'p.section = s.section', 'teacher_staff.board_section(p.section) = teacher_staff.board_section(s.section)');
  src := replace(src, 'ad.section = s.section', 'ad.section = teacher_staff.board_section(s.section)');
  if (length(src) - length(replace(src, 'board_section', ''))) / length('board_section') <> 4 then
    raise exception 'regular_class_rows is not as expected; nothing changed';
  end if;
  execute src;
end $$;

insert into teacher_staff.system_settings (key, value)
values ('honours_teachers', '{"departments": ["Management", "Business Administration"], "shortnames": ["MAK"]}')
on conflict (key) do nothing;
