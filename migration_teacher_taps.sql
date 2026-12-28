-- Each tap is stored as it arrives (in_time = the tap's time); the dashboard pairs them into in and out
-- with the day's routine in hand: a tap on another device means the teacher has moved to the next class.
create unique index if not exists teacher_punches_once on teacher_staff.teacher_punches (teacher_id, punch_date, in_time);

create or replace function student.record_teacher_punch(p_uid text, p_date date, p_time time, p_device text)
returns jsonb language plpgsql security definer set search_path = teacher_staff, student, public as $$
declare
  v_uid text := upper(regexp_replace(coalesce(p_uid, ''), '[^0-9A-Fa-f]', '', 'g'));
  v_id text; v_name text; v_device text;
begin
  if v_uid = '' then return jsonb_build_object('result', 'unknown'); end if;
  -- a relayed tap carries the terminal's name, a direct one its hash: keep the hash
  select device_hash into v_device from student.device_health
   where device_hash = p_device or coalesce(nullif(device_name_by_system, ''), nullif(device_name, '')) = p_device
   order by (device_hash = p_device) desc, created_at desc limit 1;
  v_device := coalesce(v_device, p_device);
  select teacher_id, shortname into v_id, v_name from teacher_staff.users_profile where upper(nfc_uid) = v_uid;
  if v_id is null then
    if not exists (select 1 from student.students_data where upper(nfc_uid) = v_uid) then
      insert into teacher_staff.unknown_card_taps (uid, device_hash) values (v_uid, v_device)
      on conflict (uid) do update set device_hash = excluded.device_hash, tapped_at = now();
    end if;
    return jsonb_build_object('result', 'unknown');
  end if;
  insert into teacher_staff.teacher_punches (teacher_id, device_hash, punch_date, in_time) values (v_id, v_device, p_date, p_time)
  on conflict (teacher_id, punch_date, in_time) do nothing;
  return jsonb_build_object('result', 'ok', 'name', v_name);
end $$;
notify pgrst, 'reload schema';
