-- Gyany answers questions about exam results (lib/results-chat.mjs). Additive: one more kind of chat log entry, and the help topics.
begin;
alter table public.help_log drop constraint if exists help_log_source_check;
alter table public.help_log add constraint help_log_source_check check (source in ('faq','topic','ai','unknown','refused','limit','error','suggestion','chat','general','result'));

insert into public.help_kb (portal, topic, body, keywords)
select * from (values
  ('teachers', 'Ask Gyany for exam results',
   'You can ask Gyany for saved exam results in this chat. Name a student ("result of" and the name), give a student ID, or a class, section and roll. You can also ask about a class: who failed, top 10, the average in a subject, or Half Yearly only. Class teachers and subject teachers can ask about their own students. Admin, VP, Cord and the Principal can ask about any student. Only results already uploaded in the portal can be shown.',
   'ask gyany result results marks gpa student class failed top average রেজাল্ট ফলাফল নম্বর folafol'),
  ('students', 'Ask Gyany for my result',
   'You can ask Gyany for your own exam result in this chat: type "my result", or add a subject or an exam, such as "my math marks" or "my half yearly result". You can only see your own result. If nothing is shown, the school has not uploaded that result yet.',
   'ask gyany my result results marks gpa grade রেজাল্ট ফলাফল নম্বর folafol')
) v(portal, topic, body, keywords)
where not exists (select 1 from public.help_kb k where k.topic = v.topic and k.portal = v.portal);
commit;
