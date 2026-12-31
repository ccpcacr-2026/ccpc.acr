-- Messages: a delete leaves a footprint (the row stays, marked), and a message may carry a file.
alter table teacher_staff.direct_messages add column if not exists deleted_at timestamptz, add column if not exists deleted_by text, add column if not exists attachment jsonb;
notify pgrst, 'reload schema';

insert into public.help_faq (portal, question, q_norm, answer, source, status)
select v.p, v.q, v.n, v.a, 'admin', 'approved' from (values
  ('teachers', 'How do I send a file or picture in a message?', 'how do i send a file or picture in a message', 'Open the conversation in Messages (or a committee chat), press the paperclip, choose the file and confirm. Pictures, PDF, Word, Excel, PowerPoint and text files under 10 MB can be sent. Anything typed in the box goes with it.'),
  ('teachers', 'How do I delete a message?', 'how do i delete a message', 'Press the bin on your own message and confirm. The words and file are removed from view, and both sides see that a message was deleted. In a committee chat you can delete your latest message.'),
  ('students', 'How do I send a file or picture to a teacher?', 'how do i send a file or picture to a teacher', 'Open the conversation in Messages, press the paperclip, choose the file and confirm. Pictures, PDF, Word, Excel, PowerPoint and text files under 10 MB can be sent.')
) as v(p, q, n, a)
where not exists (select 1 from public.help_faq f where f.portal = v.p and f.q_norm = v.n);
