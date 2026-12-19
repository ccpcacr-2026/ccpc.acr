-- Follow-up to migration_routine_college_subject_names.sql (owner's answers):
--  * Practical (PRACPCB) = Physics / Chemistry / Biology practical, taken by the three teachers in that order (LB / SKS / TA);
--    written one subject per teacher so each teacher's own routine shows his practical.
--  * ED = Engineering Drawing: the section splits in two groups, one takes Engineering Drawing and the other Biology in the same period.
begin;
update teacher_staff.routine_slots set subject = 'Practical PHY/Practical CHEM/Practical BIO' where section = 'college' and subject = 'Practical';
update teacher_staff.routine_slots set subject = 'Engineering Drawing/Biology' where section = 'college' and subject = 'ED/Biology';
commit;
