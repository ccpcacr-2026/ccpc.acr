-- Bangla Version / English Version on bank questions and flashcards. Additive.
alter table teacher_staff.qbank_questions add column if not exists version text;
alter table student.submissions add column if not exists version text;
notify pgrst, 'reload schema';
