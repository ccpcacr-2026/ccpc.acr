-- Optional password on a question set sent to the Exam Committee (scrypt hash, never the password itself).
-- Additive and safe to run again.
alter table teacher_staff.exam_papers add column if not exists password_hash text;
update public.help_kb set body = body || ' You can also set a password when sending, or later from Papers; the committee must type it to open the set. Give it to them yourself, it is not in the notice.',
  keywords = keywords || ' password lock পাসওয়ার্ড'
where portal = 'teachers' and topic = 'Send a question set to the exam committee' and body not like '%set a password when sending%';
notify pgrst, 'reload schema';
