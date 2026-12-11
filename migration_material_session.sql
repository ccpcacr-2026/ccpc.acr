-- Study material can be shared with one session of a class. Empty means every
-- session, which is what all material shared before this keeps.
alter table student.materials add column if not exists session text;
notify pgrst, 'reload schema';
