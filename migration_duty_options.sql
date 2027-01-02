-- Duty type and place of a teacher on duty, and the list of everything entered before (offered again in the duty form).
begin;
alter table teacher_staff.routine_absences add column if not exists duty_type text, add column if not exists duty_place text;
create table if not exists teacher_staff.duty_options (
  id         bigint generated always as identity primary key,
  cause      text not null check (cause in ('duty_campus', 'duty_outside')),
  kind       text not null check (kind in ('type', 'place')),
  label      text not null,
  label_key  text generated always as (lower(label)) stored,
  last_used  timestamptz not null default now(),
  created_by text,
  unique (cause, kind, label_key)
);
alter table teacher_staff.duty_options enable row level security;
revoke all on teacher_staff.duty_options from anon, authenticated;
grant select, insert, update, delete on teacher_staff.duty_options to service_role;
-- texts written before: the first line is the duty, the other lines are the place
update teacher_staff.routine_absences
   set duty_type = left(btrim(regexp_replace(split_part(description, E'\n', 1), '\s+', ' ', 'g')), 120),
       duty_place = nullif(left(btrim(regexp_replace(case when position(E'\n' in description) > 0 then substr(description, position(E'\n' in description) + 1) else '' end, '\s+', ' ', 'g')), 80), '')
 where source = 'manual' and cause in ('duty_campus', 'duty_outside') and duty_type is null and btrim(coalesce(description, '')) <> '';
insert into teacher_staff.duty_options (cause, kind, label, last_used)
  select cause, 'type', min(duty_type), max(created_at) from teacher_staff.routine_absences where duty_type <> '' group by cause, lower(duty_type)
  union all
  select cause, 'place', min(duty_place), max(created_at) from teacher_staff.routine_absences where duty_place <> '' group by cause, lower(duty_place)
on conflict do nothing;
commit;
notify pgrst, 'reload schema';
select cause, kind, label from teacher_staff.duty_options order by 1, 2;
