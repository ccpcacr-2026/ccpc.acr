-- Section coordinators are now plain roles in Users & Access: 'School Cord', 'College Cord', 'Honours Cord'
-- (given on top of Cord). Applied 2026-12-19.
update teacher_staff.app_users set role='Cord,School Cord' where user_id='12009131' and role='Cord';
update teacher_staff.app_users set role='Teacher,Cord,College Cord' where user_id='22011129' and role='Teacher,Cord';
