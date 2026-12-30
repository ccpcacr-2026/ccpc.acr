-- Class coordinators: who watches which class (or class + section), and what they checked.
create table if not exists teacher_staff.class_coordinators (
  id bigint generated always as identity primary key,
  user_id text not null,
  class text not null,                       -- as in student records: Six, Nine ...
  section text not null default '',          -- '' = every section
  created_by text,
  created_at timestamptz not null default now(),
  unique (user_id, class, section)
);
create table if not exists teacher_staff.coordinator_reviews (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('diary', 'lesson_plan')),
  item_id text not null,
  user_id text not null,
  decision text not null check (decision in ('checked', 'approved', 'returned', 'remark')),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists coordinator_reviews_item on teacher_staff.coordinator_reviews (kind, item_id);
alter table teacher_staff.class_coordinators enable row level security;
alter table teacher_staff.coordinator_reviews enable row level security;
grant select, insert, update, delete on teacher_staff.class_coordinators, teacher_staff.coordinator_reviews to service_role;
notify pgrst, 'reload schema';
