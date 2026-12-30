-- MAK in the college and honours routine is Momena Akhter (22011132). Run 2026-12-30.
UPDATE teacher_staff.routine_slots SET teacher_ids = ARRAY['22011132']
 WHERE section IN ('college','honours') AND teacher_shortnames = ARRAY['MAK'] AND teacher_ids = ARRAY[''];
