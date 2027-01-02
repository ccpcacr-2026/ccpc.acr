-- Lesson Distribution: "only my classes" or "all classes with partners", and chapters typed under two names.
-- Additive only.
begin;
alter table teacher_staff.lesson_schedule_tracks add column if not exists reserve_count int;   -- a teacher's own plan keeps its own reserve
alter table teacher_staff.lesson_schedule_tracks add column if not exists mode text;

-- Two names of one book that are (or are not) the same chapter. Only rows decided by a person join chapters;
-- Gemini's answers are kept so that it is asked once per pair.
create table if not exists teacher_staff.lesson_chapter_same (
  id bigint generated always as identity primary key,
  syllabus_class text not null,
  book text not null,
  version text not null,
  key_a text not null,
  key_b text not null,
  name_a text not null,
  name_b text not null,
  same boolean not null,
  source text not null check (source in ('gemini', 'person')),
  decided_by text,
  decided_at timestamptz not null default now(),
  unique (syllabus_class, book, version, key_a, key_b)
);
alter table teacher_staff.lesson_chapter_same enable row level security;
revoke all on teacher_staff.lesson_chapter_same from public, anon, authenticated;
grant all on teacher_staff.lesson_chapter_same to service_role;
grant usage, select on all sequences in schema teacher_staff to service_role;
commit;
notify pgrst, 'reload schema';
