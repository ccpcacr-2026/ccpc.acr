-- Uploaded Routine Plotter CSV timetables (Class Routine + Personal Routine
-- rendering). Additive-only, idempotent — safe to re-run.
--
-- Model: each upload is kept (never destructive — matches this repo's
-- additive-only convention), and "the active timetable" is simply whichever
-- upload has the most recent created_at. Cells are stored at class+day+period
-- grain with the raw composite teacher string plus the already-split atom
-- list, so both Class Routine (needs the raw string) and Personal Routine
-- (needs the atoms, to match a single teacher appearing in a composite like
-- "AHL/SBS") can be built straight from the same rows without re-parsing.

create table if not exists exam.timetable_uploads (
  id bigint generated always as identity primary key,
  file_name text,
  working_days jsonb not null default '[]'::jsonb,
  classes jsonb not null default '[]'::jsonb,
  teachers jsonb not null default '[]'::jsonb,
  uploaded_by text,
  created_at timestamptz not null default now()
);
grant all on exam.timetable_uploads to service_role;

create table if not exists exam.timetable_cells (
  id bigint generated always as identity primary key,
  upload_id bigint not null references exam.timetable_uploads(id) on delete cascade,
  class_name text not null,
  day text not null,
  period int not null,
  subject text not null,
  teacher_raw text not null,
  -- The composite teacher string split on '/', trimmed — e.g. "AHL/SBS" ->
  -- ["AHL","SBS"] — so a Personal Routine lookup for either atom matches
  -- this one cell.
  teachers jsonb not null default '[]'::jsonb
);
create index if not exists timetable_cells_upload_idx on exam.timetable_cells (upload_id);
create index if not exists timetable_cells_upload_class_idx on exam.timetable_cells (upload_id, class_name);
create index if not exists timetable_cells_teachers_gin_idx on exam.timetable_cells using gin (teachers);
grant all on exam.timetable_cells to service_role;

notify pgrst, 'reload schema';
