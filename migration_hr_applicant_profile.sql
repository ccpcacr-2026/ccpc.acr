-- The applicant's saved profile (the college's "Profile (for teacher)" details). It fills the application form automatically when they apply
-- for any circular, and is updated from each application they send. Shape: { "<field id>": { "label": "...", "type": "...", "value": ... } }. Additive only.
alter table teacher_staff.hr_applicants add column if not exists profile jsonb not null default '{}'::jsonb;
notify pgrst, 'reload schema';
