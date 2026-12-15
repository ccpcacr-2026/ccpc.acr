-- Gyany: answers for questions people asked that had no help topic (homework, joining a club, inventory requests,
-- importing a routine, leave). Appends to existing topics and adds one. Safe to run more than once.
begin;

update public.help_kb set
  body = body || ' To give homework, write a diary note and choose the type Homework / To-do. Add the subject and the due date, then choose who it is for: the whole class, a class and section, or specific students. Those students are told, and can read it in the Diary in their portal.',
  keywords = keywords || ' homework assignment assign give set task to-do todo due date বাড়ির কাজ হোমওয়ার্ক'
where id = 129 and topic = 'Diary notes, counselling and discipline' and body not like '%choose the type Homework%';

update public.help_kb set
  body = body || ' Teachers do not join a club on their own. An Admin or coordinator assigns a teacher to a club in Manage Clubs, and then My Club shows that club''s members. Students choose their own club in the Student Portal while self-assignment is open.',
  keywords = keywords || ' join joining member enrol enroll assign become club teacher ক্লাব'
where id = 28 and topic = 'Clubs' and body not like '%Teachers do not join a club%';

update public.help_kb set
  body = body || ' There is no request form in the portal. To get an item, ask an Inventory Admin, who hands items out with Distribute.',
  keywords = keywords || ' request ask get need issue borrow demand item stock'
where id = 26 and topic = 'Inventory' and body not like '%no request form%';

update public.help_kb set
  body = body || ' Teachers cannot import a routine. The routine comes from the school''s routine sheet, which an Admin connects under System, Routine Settings. If your periods look wrong, tell an Admin.',
  keywords = keywords || ' import upload excel sheet load create make add routine'
where id = 5 and topic = 'Routine' and body not like '%cannot import a routine%';

insert into public.help_kb (portal, topic, body, keywords, active)
select 'teachers', 'Leave and absence',
  'The portal does not have a leave request form, so you cannot apply for leave or tell anyone you will leave early from here. Please ask an Admin how your school wants leave to be requested.',
  'leave leaves absent absence off day early late permission apply holiday sick ছুটি',
  true
where not exists (select 1 from public.help_kb where topic = 'Leave and absence' and portal = 'teachers');

commit;

-- Counselling: spelling variants and the way people ask ("send a student for counselling").
update public.help_kb set
  keywords = keywords || ' counseling councelling counselor counsellor counciling refer referral send sent'
where id = 129 and topic = 'Diary notes, counselling and discipline' and keywords not like '%councelling%';
