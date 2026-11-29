-- Replaces the Google-Sheets-backed "My Routine" (ccpc-teachers) and class/
-- teacher routine (ccpc-students) displays with data an Admin/Cord pastes
-- once via the new "Print Routines" tool (Routine module), auto-matched to
-- real teacher accounts by shortname. Section-aware (school/college/
-- honours, same three sections the existing Routine module already uses)
-- since each section's teacher directory and class list are independent.
--
-- Lives in teacher_staff (not a new schema) so ccpc-students can read it
-- cross-schema via the exact same Accept-Profile/Content-Profile:
-- teacher_staff override it already uses for other teacher_staff tables.
create table if not exists teacher_staff.routine_slots (
  id bigint generated always as identity primary key,
  section text not null check (section in ('school', 'college', 'honours')),
  class_name text not null,
  grade text,
  version text,
  day_of_week smallint not null,   -- 0=Sunday .. 6=Saturday
  period_idx smallint not null,    -- 0..7, raw P1..P8 column index
  period_label text not null,      -- one of the 8 fixed personal-routine labels (1st,2nd,3rd,4th/junior tiffin,4th/senior tiffin,5th,6th,7th)
  teacher_shortnames text[] not null default '{}', -- as parsed from the CSV cell, split on '/'
  teacher_ids text[] not null default '{}',        -- resolved real teacher_id per shortname above, same order, '' if unmatched
  subject text,
  created_at timestamptz not null default now()
);
create unique index if not exists routine_slots_section_class_day_period_idx
  on teacher_staff.routine_slots (section, class_name, day_of_week, period_idx);
create index if not exists routine_slots_teacher_ids_idx
  on teacher_staff.routine_slots using gin (teacher_ids);
grant all on teacher_staff.routine_slots to service_role;

-- One row per publish, for audit/troubleshooting ("why didn't my routine show up" -> check unmatched_shortnames).
create table if not exists teacher_staff.routine_imports (
  id bigint generated always as identity primary key,
  section text not null,
  imported_by text,
  row_count int not null default 0,
  matched_teacher_count int not null default 0,
  unmatched_shortnames text[] not null default '{}',
  created_at timestamptz not null default now()
);
grant all on teacher_staff.routine_imports to service_role;

notify pgrst, 'reload schema';
