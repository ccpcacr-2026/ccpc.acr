-- Personnel Record form: two new saved fields.
--   education_records.group_subject  = "Group/Subject" on each education row
--   users_profile.publications       = "Paper Publications (if any)" text with links
-- (Emergency Contact already has the users_profile.emergency_contact column.)
-- Additive only; run as supabase_admin, which owns these tables.
begin;
alter table teacher_staff.education_records add column if not exists group_subject text;
alter table teacher_staff.users_profile     add column if not exists publications text;
notify pgrst, 'reload schema';
commit;
