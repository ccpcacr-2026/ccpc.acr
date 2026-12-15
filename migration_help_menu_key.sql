-- Gyany menu access: every help topic belongs to one portal menu (or none = always allowed), so an Admin can switch
-- Gyany off for one menu, for a role, or for one person. Safe to run more than once.
begin;
alter table public.help_kb add column if not exists menu_key text;

-- staff portal (keys are the Module Access keys)
update public.help_kb set menu_key = m.k from (values
  (4,'dashboard'),(5,'routine'),(6,'calendar'),(7,'announcements_admin'),(8,'messages'),(9,'notifications'),(10,'forum'),
  (11,'student_portal'),(12,'committees'),(13,'lesson_plan'),(14,'question_bank'),(15,'quizzes'),(16,'challenges'),
  (17,'study_reviews'),(18,'flashcards'),(19,'rewards'),(20,'xp_board'),(21,'xp_settings'),(22,'textbooks'),(23,'bus_tracker'),
  (24,'transport'),(25,'users'),(26,'inventory'),(27,'my_payslips'),(28,'clubs'),(29,'student_portal'),(30,'admission_admin'),
  (31,'admission_admin'),(32,'sms_export'),(33,'omr_results'),(34,'ssc_result_analysis'),(35,'id_card_process'),(36,'payroll_admin'),
  (37,'permissions'),(38,'help_chat'),(75,'lesson_plan'),(126,'system'),(128,'student_portal'),(129,'student_portal'),(135,'db_backup'),
  (139,'registration_admin'),(140,'inventory_admin'),(141,'payroll_admin'),(142,'accounts_admin'),(160,'student_message_history')
) as m(id,k) where help_kb.id = m.id and help_kb.portal = 'teachers' and help_kb.menu_key is distinct from m.k;

-- student portal (keys are the student menu ids)
update public.help_kb set menu_key = m.k from (values
  (40,'profile'),(41,'attendance'),(42,'announcements'),(43,'student-diary'),(44,'schedule'),(45,'wallet'),(46,'fees'),
  (47,'canteen'),(48,'stationary'),(49,'teachers'),(50,'bus-tracking'),(51,'textbooks'),(52,'quizzes'),(53,'quizzes'),
  (54,'quizzes'),(55,'quizzes'),(56,'quizzes'),(57,'quizzes'),(58,'quizzes'),(59,'quizzes'),(60,'quizzes'),(61,'my-results')
) as m(id,k) where help_kb.id = m.id and help_kb.portal = 'students' and help_kb.menu_key is distinct from m.k;
commit;
