-- Learning paths: study material taken in a fixed order. A step is finished when
-- the student's counted study time on its material reaches the time set. Additive.
create table if not exists student.study_paths (
  id               bigint generated always as identity primary key,
  title            text not null,
  class_name       text not null,
  session          text,                                  -- null = every session of the class
  steps            jsonb not null default '[]'::jsonb,    -- in order: [{"material_id": 1, "seconds": 300}]
  published        boolean not null default false,
  archived         boolean not null default false,
  created_by       text not null,
  created_by_name  text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists study_paths_class on student.study_paths (class_name) where published and not archived;

-- Kept once earned, so raising the time later does not undo it.
create table if not exists student.study_step_done (
  path_id      bigint not null references student.study_paths (id) on delete cascade,
  material_id  bigint not null,
  student_id   text not null,
  done_at      timestamptz not null default now(),
  primary key (path_id, material_id, student_id)
);
create index if not exists study_step_done_student on student.study_step_done (student_id);

alter table student.study_paths     enable row level security;
alter table student.study_step_done enable row level security;
revoke all on student.study_paths, student.study_step_done from public, anon, authenticated;
grant  all on student.study_paths, student.study_step_done to service_role;
grant  usage, select on all sequences in schema student to service_role;

notify pgrst, 'reload schema';
