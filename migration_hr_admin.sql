-- HR Admin: job circulars with a designed application form, and the applications people send in by mobile number + SMS code. Additive only.
-- fields: the form the applicant fills, [{ id, type, label, required, ... }] (see lib/hr-form.mjs).
-- hr_applications.data: the answers keyed by field id. phone is the number verified by SMS (01XXXXXXXXX), one application per number per circular.

create table if not exists teacher_staff.hr_circulars (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  post_name   text not null default '',
  description text not null default '',
  deadline    date,
  status      text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  fields      jsonb not null default '[]'::jsonb,
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists teacher_staff.hr_applications (
  id          uuid primary key default gen_random_uuid(),
  circular_id uuid not null references teacher_staff.hr_circulars(id) on delete cascade,
  phone       text not null,
  data        jsonb not null default '{}'::jsonb,
  status      text not null default 'submitted' check (status in ('submitted', 'shortlisted', 'interview', 'selected', 'rejected')),
  note        text not null default '',
  ref_no      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (circular_id, phone)
);
create index if not exists hr_applications_circular on teacher_staff.hr_applications (circular_id, created_at desc);

alter table teacher_staff.hr_circulars    enable row level security;
alter table teacher_staff.hr_applications enable row level security;
revoke all on teacher_staff.hr_circulars, teacher_staff.hr_applications from anon, authenticated;
grant select, insert, update, delete on teacher_staff.hr_circulars, teacher_staff.hr_applications to service_role;

notify pgrst, 'reload schema';
