-- Teachers punch their own NFC card on the attendance device; the Live Classes dashboard reads these.
alter table teacher_staff.users_profile add column if not exists nfc_uid text;
create unique index if not exists users_profile_nfc_uid on teacher_staff.users_profile (upper(nfc_uid)) where coalesce(nfc_uid, '') <> '';

create table if not exists teacher_staff.teacher_punches (
  id bigint generated always as identity primary key,
  teacher_id text not null,
  device_hash text,
  punch_date date not null,
  in_time time not null,
  out_time time,
  auto_closed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists teacher_punches_day on teacher_staff.teacher_punches (punch_date, teacher_id);
alter table teacher_staff.teacher_punches enable row level security;
-- cards nobody owns yet, so they can be given to a teacher from the dashboard
create table if not exists teacher_staff.unknown_card_taps (
  uid text primary key, device_hash text, tapped_at timestamptz not null default now()
);
alter table teacher_staff.unknown_card_taps enable row level security;
grant select, insert, update, delete on teacher_staff.teacher_punches, teacher_staff.unknown_card_taps to service_role;
drop policy if exists service_all on teacher_staff.teacher_punches;
create policy service_all on teacher_staff.teacher_punches for all to service_role using (true) with check (true);
drop policy if exists service_all on teacher_staff.unknown_card_taps;
create policy service_all on teacher_staff.unknown_card_taps for all to service_role using (true) with check (true);

-- One tap. In and out alternate; a punch left open is closed 45 minutes after it began.
-- Safe to send twice (the device replays its offline queue).
create or replace function student.record_teacher_punch(p_uid text, p_date date, p_time time, p_device text)
returns jsonb language plpgsql security definer set search_path = teacher_staff, student, public as $$
declare
  v_uid text := upper(regexp_replace(coalesce(p_uid, ''), '[^0-9A-Fa-f]', '', 'g'));
  v_id text; v_name text; r record;
begin
  if v_uid = '' then return jsonb_build_object('result', 'unknown'); end if;
  select teacher_id, shortname into v_id, v_name from teacher_staff.users_profile where upper(nfc_uid) = v_uid;
  if v_id is null then
    if not exists (select 1 from student.students_data where upper(nfc_uid) = v_uid) then
      insert into teacher_staff.unknown_card_taps (uid, device_hash) values (v_uid, p_device)
      on conflict (uid) do update set device_hash = excluded.device_hash, tapped_at = now();
    end if;
    return jsonb_build_object('result', 'unknown');
  end if;
  perform pg_advisory_xact_lock(hashtext('punch:' || v_id));
  if exists (select 1 from teacher_staff.teacher_punches where teacher_id = v_id and punch_date = p_date
             and (abs(extract(epoch from (in_time - p_time))) < 120 or (not auto_closed and abs(extract(epoch from (out_time - p_time))) < 120))) then
    return jsonb_build_object('result', 'duplicate', 'name', v_name);
  end if;
  select * into r from teacher_staff.teacher_punches
   where teacher_id = v_id and punch_date = p_date and out_time is null and in_time < p_time
   order by in_time desc limit 1;
  if found then
    if p_time - r.in_time <= interval '45 minutes' then
      update teacher_staff.teacher_punches set out_time = p_time where id = r.id;
      return jsonb_build_object('result', 'out', 'name', v_name);
    end if;
    update teacher_staff.teacher_punches set out_time = r.in_time + interval '45 minutes', auto_closed = true where id = r.id;
  end if;
  insert into teacher_staff.teacher_punches (teacher_id, device_hash, punch_date, in_time) values (v_id, p_device, p_date, p_time);
  return jsonb_build_object('result', 'in', 'name', v_name);
end $$;

-- The cards the devices should recognise.
create or replace function student.get_teacher_cards()
returns table (uid text, name text) language sql stable security definer set search_path = teacher_staff, public as $$
  select upper(nfc_uid), coalesce(nullif(shortname, ''), teacher_id) from teacher_staff.users_profile where coalesce(nfc_uid, '') <> ''
$$;

-- Students present and passed out per class group for one day (web marks override the device).
create or replace function student.live_class_counts(p_date date)
returns table (class text, section text, grp text, session text, total bigint, present bigint, passed_out bigint)
language sql stable set search_path = student, public as $$
  select s.class, s.section, coalesce(s."group", ''), coalesce(s.session, ''),
    count(distinct s.student_id),
    count(distinct s.student_id) filter (where coalesce(o.status, case when a.student_id is not null then 'present' end) in ('present', 'late')),
    count(distinct s.student_id) filter (where a.pass->>'status' = 'out')
  from student.students_data s
  left join student.attendance_records a on a.student_id = s.student_id and a.date = p_date
  left join student.manual_attendance_overrides o on o.student_id = s.student_id and o.date = p_date
  group by 1, 2, 3, 4
$$;

revoke all on function student.record_teacher_punch(text, date, time, text), student.get_teacher_cards(), student.live_class_counts(date) from public, anon, authenticated;
grant execute on function student.record_teacher_punch(text, date, time, text), student.get_teacher_cards(), student.live_class_counts(date) to service_role;
notify pgrst, 'reload schema';
