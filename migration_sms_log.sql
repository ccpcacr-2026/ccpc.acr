-- SMS history: one row per message handed to the SMS provider (Administration > SMS Gateway shows it with the cost). Additive only.
-- phone is the full number the message went to; user_id / user_name / designation say who it was for (a snapshot, so it stays right if the profile changes later). The table is readable only by the Super Admin screen. parts = how many SMS parts the text uses (160 characters, or 70 with Bangla/other symbols; longer texts are split).
-- ok = the provider accepted it; failed messages are kept (no cost) so a wrong key or empty balance can be seen.

create table if not exists teacher_staff.sms_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  purpose text not null default '',
  phone   text not null default '',
  user_id text not null default '',
  user_name text not null default '',
  designation text not null default '',
  chars   integer not null default 0,
  parts   integer not null default 1,
  ok      boolean not null,
  error   text not null default ''
);
create index if not exists sms_log_at on teacher_staff.sms_log (at desc);

alter table teacher_staff.sms_log enable row level security;
revoke all on teacher_staff.sms_log from anon, authenticated;
grant select, insert, update, delete on teacher_staff.sms_log to service_role;
grant usage, select on sequence teacher_staff.sms_log_id_seq to service_role;

notify pgrst, 'reload schema';
