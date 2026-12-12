-- Who entered a scan / marks value. Additive only.
-- scan_option_history gets the user id and the name at the time of the entry;
-- admission_applications.scan_by keeps, per scan option, who entered the
-- CURRENT value: { "<option_key>": { "id": "<user_id>", "name": "<full name>", "at": "<iso time>" } }.
-- Entries made before this migration stay without a user.
alter table admission.scan_option_history
  add column if not exists entered_by text,
  add column if not exists entered_by_name text;

alter table admission.admission_applications
  add column if not exists scan_by jsonb not null default '{}'::jsonb;

grant all on admission.scan_option_history to service_role;
grant all on admission.admission_applications to service_role;

notify pgrst, 'reload schema';
