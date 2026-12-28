-- The name an admin gives a P10 display (its device_name is the firmware's own and is rewritten on each check-in).
alter table student.p10_display_devices add column if not exists display_name text;
notify pgrst, 'reload schema';
