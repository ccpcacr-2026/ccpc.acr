-- Keep Half Yearly, Yearly and Aggregated records apart, and the columns needed to print the sheet again.
alter table student.class_records add column if not exists exam text not null default 'Aggregated';
alter table student.class_records add column if not exists contact text;
alter table student.class_records add column if not exists gender text;
alter table student.class_records add column if not exists pre_exam text;
alter table student.class_records add column if not exists pre_result text;
alter table student.class_records drop constraint if exists class_records_session_student_id_key;
create unique index if not exists class_records_one on student.class_records (session, exam, student_id);
notify pgrst, 'reload schema';
