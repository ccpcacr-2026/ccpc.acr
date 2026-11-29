-- Replaces the Google-Sheets/Apps-Script-backed daily Adjustment Board
-- ("Selected" sheet + separate Archive sheet + Drive-hosted PDF) with this
-- app's own database — confirmed safe because the Kodular mobile app that
-- used to share this same write path is no longer in use.
--
-- Unlike the old Sheets system (which had to physically COPY the day's
-- schedule into a working "Selected" tab because spreadsheets can't join),
-- this needs no snapshot at all: "today's board" is always computed live
-- by joining teacher_staff.routine_slots (the published weekly routine,
-- for that date's weekday) with whatever substitutions exist in
-- routine_adjustments for that one day — including past days, which makes
-- this the archive too, with no separate table or sync needed.
create table if not exists teacher_staff.routine_adjustment_days (
  id bigint generated always as identity primary key,
  section text not null check (section in ('school', 'college', 'honours')),
  adjustment_date date not null,
  weekday text not null,
  setup_by text,
  setup_at timestamptz not null default now()
);
create unique index if not exists routine_adjustment_days_section_date_idx
  on teacher_staff.routine_adjustment_days (section, adjustment_date);
grant all on teacher_staff.routine_adjustment_days to service_role;

-- One row per actual substitution made for a set-up day. The absent
-- teacher's own board cell becomes just the substitute's shortname; the
-- substitute's own board, read at the SAME raw period, shows the absent
-- teacher's original class/subject annotated with who they're covering for
-- — both sides are derived live from this one row at read time (see
-- getTodayRoutineBoard), never stored twice.
create table if not exists teacher_staff.routine_adjustments (
  id bigint generated always as identity primary key,
  day_id bigint not null references teacher_staff.routine_adjustment_days(id) on delete cascade,
  absent_teacher_shortname text not null,
  period_label text not null,
  original_class_name text,
  original_subject text,
  substitute_teacher_shortname text not null,
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists routine_adjustments_day_teacher_period_idx
  on teacher_staff.routine_adjustments (day_id, absent_teacher_shortname, period_label);
grant all on teacher_staff.routine_adjustments to service_role;

notify pgrst, 'reload schema';
