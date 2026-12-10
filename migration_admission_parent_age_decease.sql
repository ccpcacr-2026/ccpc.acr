-- Father's/Mother's Details simplified to Name, Age, Date of Decease (if not
-- alive), Occupation. Age and Date of Decease never existed as admission
-- applicant fields before (only as a separate, unrelated teacher/staff
-- bio-data concept) -- added here as new, additive columns, same plain-text
-- convention as every other optional field on this table (see
-- migration_admission_applications_builtin_fields.sql). Superseded fields
-- (father/mother designation/education/contact/nid/office_address/
-- yearly_income) are left in place, inert -- never dropped, so already-
-- collected data isn't lost.
alter table admission.admission_applications
  add column if not exists father_age text,
  add column if not exists father_date_of_decease text,
  add column if not exists mother_age text,
  add column if not exists mother_date_of_decease text;

notify pgrst, 'reload schema';
