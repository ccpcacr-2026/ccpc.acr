-- HR applicants get an account (mobile number + password, set after the first SMS code) and a dashboard of their own activity. Additive only.
-- hr_applicants: one row per mobile number. password_hash is salted scrypt (never the password). pw_changed_at changes with every new password and signs out other devices.
-- hr_application_events: what happened to an application (submitted, edited, status changed by HR); the applicant sees these on the dashboard.

create table if not exists teacher_staff.hr_applicants (
  phone          text primary key,
  name           text not null default '',
  password_hash  text not null,
  created_at     timestamptz not null default now(),
  pw_changed_at  timestamptz not null default now(),
  last_login_at  timestamptz
);

create table if not exists teacher_staff.hr_application_events (
  id             bigserial primary key,
  application_id uuid not null references teacher_staff.hr_applications(id) on delete cascade,
  at             timestamptz not null default now(),
  kind           text not null default '',
  text           text not null default ''
);
create index if not exists hr_application_events_app on teacher_staff.hr_application_events (application_id, at desc);

alter table teacher_staff.hr_applicants         enable row level security;
alter table teacher_staff.hr_application_events enable row level security;
revoke all on teacher_staff.hr_applicants, teacher_staff.hr_application_events from anon, authenticated;
grant select, insert, update, delete on teacher_staff.hr_applicants, teacher_staff.hr_application_events to service_role;
grant usage, select on sequence teacher_staff.hr_application_events_id_seq to service_role;

notify pgrst, 'reload schema';
