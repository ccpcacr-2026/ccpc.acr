-- What people asked the in-app Gemini agent and what they confirmed. Only the server reads or writes it.
create table if not exists teacher_staff.gemini_agent_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id text not null,
  kind text not null,
  tool text,
  detail text
);
create index if not exists gemini_agent_log_at on teacher_staff.gemini_agent_log (at desc);
alter table teacher_staff.gemini_agent_log enable row level security;
grant select, insert on teacher_staff.gemini_agent_log to service_role;
grant usage, select on sequence teacher_staff.gemini_agent_log_id_seq to service_role;
notify pgrst, 'reload schema';

insert into public.help_faq (portal, question, q_norm, answer, source, status)
select 'teachers', v.q, v.n, v.a, 'admin', 'approved' from (values
  ('What is the Gemini button?', 'what is the gemini button', 'The Gemini assistant is for the Super Admin and the people the Super Admin chooses. Ask it about the portal''s information or ask it to prepare something; nothing changes until you press Confirm, and it can do only what your own account allows.')
) as v(q, n, a)
where not exists (select 1 from public.help_faq f where f.portal = 'teachers' and f.q_norm = v.n);
