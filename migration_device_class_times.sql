-- Activation times per assigned class for NFC terminals: "Six-A=08:00-10:00,Five-D=10:00-12:00".
-- A class with no time is active all day. Read by Class_in_out firmware 1.2.20+.
alter table student.device_health add column if not exists assigned_class_times text;
notify pgrst, 'reload schema';
