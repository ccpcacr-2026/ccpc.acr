-- Routine Plotter module: the secret shared between the portal and the plotter container.
-- Only the server's service key may read it.
begin;
create table if not exists teacher_staff.service_secrets (
  key   text primary key,
  value text not null
);
alter table teacher_staff.service_secrets enable row level security;
revoke all on teacher_staff.service_secrets from anon, authenticated;
grant select on teacher_staff.service_secrets to service_role;
commit;
