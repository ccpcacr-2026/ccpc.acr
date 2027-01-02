-- Change a person's User ID everywhere. The old version pointed at the former schema name ("teacher") and missed
-- class teachers, the routine, attendance, lesson plans and more. Now every column that holds a person's id is found
-- from the catalogue, so new tables are covered as well. Only the server (service_role) may run these.
create or replace function teacher_staff.person_id_columns()
returns table(sch text, tbl text, col text, is_array boolean)
language sql stable security definer set search_path = pg_catalog as $$
  select c.table_schema::text, c.table_name::text, c.column_name::text, c.data_type = 'ARRAY'
  from information_schema.columns c
  join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
  where c.table_schema in ('teacher_staff','student','exam','payroll','public','accounts','inventory','admission')
    and (c.data_type in ('text','character varying') or (c.data_type = 'ARRAY' and c.udt_name = '_text'))
    and (c.column_name ~ '(user|teacher|staff|member|owner|author|actor|evaluated|approver|employee|sender|recipient)_ids?$' or c.column_name ~ '_by(_id)?$')
    and c.table_name !~ 'backup';
$$;

create or replace function teacher_staff.rename_teacher_id(p_old_id text, p_new_id text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare r record;
begin
  if coalesce(p_old_id,'') = '' or coalesce(p_new_id,'') = '' then raise exception 'User ID cannot be blank.'; end if;
  if p_old_id = p_new_id then return; end if;
  perform 1 from teacher_staff.app_users where user_id = p_old_id for update;
  if not found then raise exception 'User ID "%" not found.', p_old_id; end if;
  if exists (select 1 from teacher_staff.app_users where user_id = p_new_id)
     or exists (select 1 from teacher_staff.users_profile where teacher_id = p_new_id) then
    raise unique_violation using message = format('User ID "%s" is already in use.', p_new_id);
  end if;
  -- Tables point at each other, so links are not checked row by row while the id changes; every linked column is in
  -- the list, and it all happens in one transaction. The setting ends with the function's work.
  perform set_config('session_replication_role', 'replica', true);
  for r in select * from teacher_staff.person_id_columns() loop
    if r.is_array then
      execute format('update %I.%I set %I = array_replace(%I, $1, $2) where $1 = any(%I)', r.sch, r.tbl, r.col, r.col, r.col) using p_old_id, p_new_id;
    else
      execute format('update %I.%I set %I = $2 where %I = $1', r.sch, r.tbl, r.col, r.col) using p_old_id, p_new_id;
    end if;
  end loop;
  perform set_config('session_replication_role', 'origin', true);
end $$;

create or replace function teacher_staff.preview_rename_teacher_id_impact(p_old_id text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare r record; n bigint; label text; res jsonb := '{}'::jsonb;
begin
  for r in select * from teacher_staff.person_id_columns() loop
    if r.is_array then execute format('select count(*) from %I.%I where $1 = any(%I)', r.sch, r.tbl, r.col) into n using p_old_id;
    else execute format('select count(*) from %I.%I where %I = $1', r.sch, r.tbl, r.col) into n using p_old_id; end if;
    if n > 0 then
      label := initcap(replace(r.tbl, '_', ' '));
      res := res || jsonb_build_object(label, coalesce((res->>label)::bigint, 0) + n);
    end if;
  end loop;
  return res;
end $$;

revoke all on function teacher_staff.person_id_columns() from public, anon, authenticated;
revoke all on function teacher_staff.rename_teacher_id(text, text) from public, anon, authenticated;
revoke all on function teacher_staff.preview_rename_teacher_id_impact(text) from public, anon, authenticated;
grant execute on function teacher_staff.person_id_columns() to service_role;
grant execute on function teacher_staff.rename_teacher_id(text, text) to service_role;
grant execute on function teacher_staff.preview_rename_teacher_id_impact(text) to service_role;
