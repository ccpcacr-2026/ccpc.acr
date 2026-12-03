-- Generic per-device command queue, the pull-based equivalent of a
-- server-to-device "webhook" for ESP32 units that have no public IP/port-
-- forward to receive an inbound push (classroom WiFi, NAT). The admin portal
-- inserts one row; whichever device matches device_name picks it up on its
-- own poll cycle (Class_in_out/p10_display firmware, ~20-30s cadence) and
-- marks it done/failed. Same convention as every other table here: additive,
-- RLS is not used (auth enforced at the route layer), grant to service_role.
create table if not exists student.device_commands (
  id bigint generated always as identity primary key,
  device_name text not null,
  command text not null,
  payload text,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  created_at timestamptz not null default now()
);
create index if not exists device_commands_lookup_idx on student.device_commands (device_name, status, created_at);
grant all on student.device_commands to service_role;

notify pgrst, 'reload schema';
