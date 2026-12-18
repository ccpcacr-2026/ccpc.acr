-- Rotating subjects (Library/PS, P.Edu./CE and any pair added in the routine settings) for the class XP.
-- Days 1-15 of a month the first subject's teacher counts a class and the second subject's teacher is free; from the 16th
-- the other way round. Admin, Cord or VP can set a subject for a day or a range of days (setting row rotating_subjects).
-- Run as supabase_admin (the class XP functions are owned by it). Safe to run again.
begin;

insert into teacher_staff.system_settings (key, value)
values ('rotating_subjects', '{"pairs":[{"first":["Library","Lib"],"second":["PS","Public Speaking"]},{"first":["P.Edu.","Physical Education"],"second":["CE"]}],"days":[]}'::jsonb)
on conflict (key) do nothing;

-- Does the teacher at position idx (1-based) of a routine cell teach on date d?
-- Only a two-subject cell with two teachers and a configured pair can be switched off; everything else counts.
create or replace function teacher_staff.rot_active(subject text, idx int, nteach int, d date)
returns boolean language plpgsql stable as $$
declare
  cfg jsonb; parts text[]; a text; b text; pr jsonb; fa text[]; sa text[]; first_idx int := 0; rg jsonb; k text := ''; hit boolean;
  nk constant text := '[^a-zA-Z0-9]+';
begin
  parts := array(select btrim(x) from unnest(string_to_array(coalesce(subject, ''), '/')) x where btrim(x) <> '');
  if coalesce(array_length(parts, 1), 0) <> 2 or nteach is distinct from 2 then return true; end if;
  select value into cfg from teacher_staff.system_settings where key = 'rotating_subjects';
  if cfg is null or jsonb_typeof(cfg->'pairs') <> 'array' then
    cfg := '{"pairs":[{"first":["Library","Lib"],"second":["PS","Public Speaking"]},{"first":["P.Edu.","Physical Education"],"second":["CE"]}],"days":[]}'::jsonb;
  end if;
  a := lower(regexp_replace(parts[1], nk, '', 'g')); b := lower(regexp_replace(parts[2], nk, '', 'g'));
  for pr in select * from jsonb_array_elements(cfg->'pairs') loop
    fa := array(select lower(regexp_replace(x, nk, '', 'g')) from jsonb_array_elements_text(pr->'first') x);
    sa := array(select lower(regexp_replace(x, nk, '', 'g')) from jsonb_array_elements_text(pr->'second') x);
    if a = any(fa) and b = any(sa) then first_idx := 1; exit; end if;
    if b = any(fa) and a = any(sa) then first_idx := 2; exit; end if;
  end loop;
  if first_idx = 0 then return true; end if;                       -- not a rotating pair
  if jsonb_typeof(cfg->'days') = 'array' then
    for rg in select * from jsonb_array_elements(cfg->'days') loop
      if (rg->>'from') ~ '^\d{4}-\d{2}-\d{2}$' and d between (rg->>'from')::date and coalesce(nullif(rg->>'to', '')::date, (rg->>'from')::date) then
        k := lower(regexp_replace(coalesce(rg->>'subject', ''), nk, '', 'g'));
      end if;
    end loop;
  end if;
  if k <> '' then
    if k = a or k = b then return k = (case when idx = 1 then a else b end); end if;
    return true;                                                    -- another subject set for the day: both teach it
  end if;
  if extract(day from d) <= 15 then return idx = first_idx; end if;
  return idx <> first_idx;
end $$;
revoke all on function teacher_staff.rot_active(text, int, int, date) from public, anon, authenticated;
grant execute on function teacher_staff.rot_active(text, int, int, date) to service_role;

create or replace function teacher_staff.regular_class_rows(d1 date, d2 date)
returns table (user_id text, class_date date, section text, class_name text, period_label text, subject text)
language sql stable as $$
  select u.tid, g.d::date, s.section, s.class_name, s.period_label, s.subject
    from generate_series(d1::timestamp, d2::timestamp, interval '1 day') g(d)
    join teacher_staff.routine_slots s on s.day_of_week = extract(dow from g.d)::int
   cross join lateral unnest(s.teacher_ids) with ordinality u(tid, n)
   where d1 is not null and d2 is not null and d2 >= d1
     and teacher_staff.rot_active(s.subject, u.n::int, cardinality(s.teacher_ids), g.d::date)
     and not exists (select 1 from teacher_staff.calendar_events e
                      where e.event_type = 'holiday' and not e.is_observance and coalesce(e.audience->>'mode', 'all') = 'all'
                        and g.d::date between e.event_date and coalesce(e.end_date, e.event_date))
     and not exists (select 1 from teacher_staff.routine_adjustments a
                       join teacher_staff.routine_adjustment_days ad on ad.id = a.day_id
                       join teacher_staff.users_profile up on lower(trim(up.shortname)) = lower(trim(a.absent_teacher_shortname))
                      where ad.adjustment_date = g.d::date and ad.section = s.section
                        and a.period_label = s.period_label and up.teacher_id = u.tid)
$$;
revoke all on function teacher_staff.regular_class_rows(date, date) from public, anon, authenticated;
grant execute on function teacher_staff.regular_class_rows(date, date) to service_role;

commit;
notify pgrst, 'reload schema';
