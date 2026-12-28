-- Yearly promotion lists: every change is kept, so it can be undone and so the
-- exams of the year that ended still find each student in their old class.
create table if not exists student.promotion_batches (
  id bigint generated always as identity primary key,
  session text not null,
  files text,
  created_by text not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by text
);
create table if not exists student.promotion_changes (
  batch_id bigint not null references student.promotion_batches(id),
  student_id text not null,
  from_year text not null,
  old_class text, old_group text, old_section text, old_roll text, old_session text,
  new_class text, new_group text, new_section text, new_roll text, new_session text,
  primary key (batch_id, student_id)
);
create index if not exists promotion_changes_year on student.promotion_changes (from_year);
alter table student.promotion_batches enable row level security;
alter table student.promotion_changes enable row level security;
revoke all on student.promotion_batches, student.promotion_changes from anon, authenticated;
grant select on student.promotion_batches, student.promotion_changes to service_role;

-- All rows or none. p_rows: [{sid, class, group, section, roll, session}]
create or replace function student.apply_promotion(p_by text, p_year text, p_files text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = student, pg_temp as $$
declare b bigint; n integer; wanted integer;
begin
  if p_year !~ '^20\d\d$' then raise exception 'bad year'; end if;
  wanted := jsonb_array_length(p_rows);
  perform pg_advisory_xact_lock(hashtext('student.apply_promotion'));
  insert into promotion_batches(session, files, created_by) values (p_year, p_files, p_by) returning id into b;
  insert into promotion_changes
  select b, s.student_id, (p_year::int - 1)::text,
         s.class, s."group", s.section, s.roll, s.session,
         r.class, coalesce(nullif(r."group", ''), 'None'), r.section, r.roll, r.session
    from jsonb_to_recordset(p_rows) as r(sid text, class text, "group" text, section text, roll text, session text)
    join students_data s on s.student_id = r.sid;
  get diagnostics n = row_count;
  if n <> wanted then raise exception 'some students were not found, nothing changed'; end if;
  update students_data s
     set class = c.new_class, "group" = c.new_group, section = c.new_section, roll = c.new_roll, session = c.new_session
    from promotion_changes c where c.batch_id = b and s.student_id = c.student_id;
  return jsonb_build_object('batch', b, 'updated', n);
end $$;

-- Puts back only students nobody has moved since.
create or replace function student.undo_promotion(p_batch bigint, p_by text)
returns jsonb language plpgsql security definer set search_path = student, pg_temp as $$
declare n integer; total integer;
begin
  perform pg_advisory_xact_lock(hashtext('student.apply_promotion'));
  update promotion_batches set undone_at = now(), undone_by = p_by where id = p_batch and undone_at is null;
  if not found then raise exception 'already undone or not found'; end if;
  select count(*) into total from promotion_changes where batch_id = p_batch;
  update students_data s
     set class = c.old_class, "group" = coalesce(c.old_group, 'None'), section = c.old_section, roll = c.old_roll, session = c.old_session
    from promotion_changes c
   where c.batch_id = p_batch and s.student_id = c.student_id
     and s.class is not distinct from c.new_class and s.section is not distinct from c.new_section
     and s.roll is not distinct from c.new_roll and s.session is not distinct from c.new_session;
  get diagnostics n = row_count;
  return jsonb_build_object('restored', n, 'kept', total - n);
end $$;
revoke all on function student.apply_promotion(text, text, text, jsonb), student.undo_promotion(bigint, text) from public, anon, authenticated;
grant execute on function student.apply_promotion(text, text, text, jsonb), student.undo_promotion(bigint, text) to service_role;
notify pgrst, 'reload schema';
