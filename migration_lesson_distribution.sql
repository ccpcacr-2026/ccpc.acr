-- Lesson distribution: term calendars, student groups, subject-to-book links, lesson plans per class-section
-- subject part, the day-by-day items, "taught" marks and a change log.
-- Additive only: nothing existing is changed. Run as postgres. The teachers' XP for "taught" marks is a
-- separate file (migration_lesson_taught_xp.sql, needs supabase_admin).
--
-- Keys the plans by (class-section, subject part, term) and by date + period, never by routine_slots.id,
-- because "Print Routines" publish replaces every routine slot row.
begin;

-- Term tables. One calendar per set of classes, or per group of students picked by Cord / VP / Admin
-- (scholarship batch, weak students, extra-ordinary students...). Holidays are NOT here: they always come
-- from teacher_staff.calendar_events and are the same for the whole institution.
create table if not exists teacher_staff.term_calendars (
  id bigint generated always as identity primary key,
  section_key text not null default 'school',
  name text not null,
  session text not null default to_char(now(), 'YYYY'),   -- academic session, e.g. 2027 or 2026-27: each year has its own term tables
  classes text[] not null default '{}',          -- routine grades this calendar covers, e.g. {VI,VII}
  group_id bigint,                               -- set when it is a student-group calendar
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists teacher_staff.terms (
  id bigint generated always as identity primary key,
  calendar_id bigint not null references teacher_staff.term_calendars(id) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  exam_name text,
  exam_start date,
  exam_end date,
  off_dates date[] not null default '{}',        -- extra no-class days for this calendar only
  sort int not null default 0,
  check (end_date >= start_date)
);
create index if not exists terms_calendar_idx on teacher_staff.terms (calendar_id, start_date);

create table if not exists teacher_staff.student_groups (
  id bigint generated always as identity primary key,
  name text not null,
  session text not null default to_char(now(), 'YYYY'),
  note text,
  created_by text,
  created_at timestamptz not null default now()
);
create table if not exists teacher_staff.student_group_members (
  group_id bigint not null references teacher_staff.student_groups(id) on delete cascade,
  student_id text not null,
  added_by text,
  added_at timestamptz not null default now(),
  primary key (group_id, student_id)
);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'term_calendars_group_fk') then
    alter table teacher_staff.term_calendars add constraint term_calendars_group_fk
      foreign key (group_id) references teacher_staff.student_groups(id) on delete set null;
  end if;
end $$;

-- For databases where the two tables already exist from the first run of this file.
alter table teacher_staff.term_calendars add column if not exists session text not null default to_char(now(), 'YYYY');
alter table teacher_staff.student_groups add column if not exists session text not null default to_char(now(), 'YYYY');
create index if not exists term_calendars_session_idx on teacher_staff.term_calendars (section_key, session);

-- A teacher links a routine subject (as the routine spells it) to the real book in the syllabus.
-- The target is always a row that exists in lesson_curricula; nothing is guessed from the class name.
create table if not exists teacher_staff.lesson_subject_links (
  id bigint generated always as identity primary key,
  routine_class text not null,                   -- routine grade, e.g. VII
  subject_part text not null,                    -- one part of a "/" subject, e.g. Islam
  subject_key text not null,                     -- lower-case, letters and digits only
  syllabus_class text not null,                  -- lesson_curricula.class_name
  book text not null,                            -- lesson_curricula.subject
  version text not null default 'Bangla Version',
  linked_by text,
  updated_at timestamptz not null default now(),
  unique (routine_class, subject_key)
);

-- One plan per term, class-section and subject part.
create table if not exists teacher_staff.lesson_schedules (
  id bigint generated always as identity primary key,
  term_id bigint not null references teacher_staff.terms(id) on delete cascade,
  section_key text not null default 'school',
  class_name text not null,                      -- routine class-section, e.g. VII-C
  subject_part text not null,
  link_id bigint references teacher_staff.lesson_subject_links(id) on delete set null,
  scope text not null default 'shared' check (scope in ('shared', 'mine', 'split')),
  reserve_count int not null default 0,
  mode text not null default 'even' check (mode in ('even', 'front')),
  hidden boolean not null default false,         -- true = students do not see it
  load_level text not null default 'ok' check (load_level in ('ok', 'low', 'over')),
  load_notified_at timestamptz,
  carried_from bigint,                           -- the earlier plan this one was started from (year to year)
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (term_id, class_name, subject_part)
);
alter table teacher_staff.lesson_schedules add column if not exists carried_from bigint;
create index if not exists lesson_schedules_class_idx on teacher_staff.lesson_schedules (class_name, subject_part);

-- Who owns which lessons. One shared track, or one per partner when the syllabus is split.
create table if not exists teacher_staff.lesson_schedule_tracks (
  id bigint generated always as identity primary key,
  schedule_id bigint not null references teacher_staff.lesson_schedules(id) on delete cascade,
  teacher_id text,                               -- null on a shared track
  scope text not null default 'shared' check (scope in ('shared', 'mine', 'split')),
  lesson_keys jsonb not null default '[]'::jsonb, -- [{curriculum_id, lecture_number}] this track teaches, in order
  unique (schedule_id, teacher_id)
);

-- The plan, one row per lesson in a class. Classes with nothing planned have no row (spare).
create table if not exists teacher_staff.lesson_schedule_items (
  id bigint generated always as identity primary key,
  schedule_id bigint not null references teacher_staff.lesson_schedules(id) on delete cascade,
  track_id bigint not null references teacher_staff.lesson_schedule_tracks(id) on delete cascade,
  class_date date not null,
  period_label text not null,
  slot_no smallint not null default 1,
  kind text not null default 'lesson' check (kind in ('lesson', 'reserve', 'held')),
  lesson_key jsonb,                              -- {curriculum_id, lecture_number}
  topic text,
  chapter text,
  pinned boolean not null default false,
  added boolean not null default false,
  changed_by text,
  changed_at timestamptz not null default now(),
  unique (track_id, class_date, period_label, slot_no)
);
create index if not exists lesson_items_day_idx on teacher_staff.lesson_schedule_items (class_date, period_label);
create index if not exists lesson_items_schedule_idx on teacher_staff.lesson_schedule_items (schedule_id, class_date);

-- "I taught this lesson for the absent teacher". Reviewed by the subject teacher / Cord / VP.
create table if not exists teacher_staff.lesson_taught_marks (
  id bigint generated always as identity primary key,
  schedule_id bigint not null references teacher_staff.lesson_schedules(id) on delete cascade,
  class_date date not null,
  period_label text not null,
  marked_by text not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (schedule_id, class_date, period_label, marked_by)
);

create table if not exists teacher_staff.lesson_schedule_log (
  id bigint generated always as identity primary key,
  schedule_id bigint references teacher_staff.lesson_schedules(id) on delete cascade,
  actor text,
  action text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists lesson_log_schedule_idx on teacher_staff.lesson_schedule_log (schedule_id, created_at desc);

-- Same access rule as the other staff tables: only the server (service role) reads or writes.
alter table teacher_staff.term_calendars          enable row level security;
alter table teacher_staff.terms                   enable row level security;
alter table teacher_staff.student_groups          enable row level security;
alter table teacher_staff.student_group_members   enable row level security;
alter table teacher_staff.lesson_subject_links    enable row level security;
alter table teacher_staff.lesson_schedules        enable row level security;
alter table teacher_staff.lesson_schedule_tracks  enable row level security;
alter table teacher_staff.lesson_schedule_items   enable row level security;
alter table teacher_staff.lesson_taught_marks     enable row level security;
alter table teacher_staff.lesson_schedule_log     enable row level security;
revoke all on teacher_staff.term_calendars, teacher_staff.terms, teacher_staff.student_groups, teacher_staff.student_group_members,
  teacher_staff.lesson_subject_links, teacher_staff.lesson_schedules, teacher_staff.lesson_schedule_tracks,
  teacher_staff.lesson_schedule_items, teacher_staff.lesson_taught_marks, teacher_staff.lesson_schedule_log
  from public, anon, authenticated;
grant all on teacher_staff.term_calendars, teacher_staff.terms, teacher_staff.student_groups, teacher_staff.student_group_members,
  teacher_staff.lesson_subject_links, teacher_staff.lesson_schedules, teacher_staff.lesson_schedule_tracks,
  teacher_staff.lesson_schedule_items, teacher_staff.lesson_taught_marks, teacher_staff.lesson_schedule_log
  to service_role;
grant usage, select on all sequences in schema teacher_staff to service_role;

commit;
notify pgrst, 'reload schema';
