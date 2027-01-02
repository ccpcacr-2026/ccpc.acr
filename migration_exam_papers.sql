-- Question sets sent to the Exam Committee. The questions are kept as they were when sent, so a later edit does not
-- change a paper the committee has read. Only the sender and the committee can open one; the server decides.
-- Additive and safe to run again.
create table if not exists teacher_staff.exam_papers (
  id              bigserial primary key,
  kind            text        not null check (kind in ('written','mcq')),
  name            text        not null,
  note            text        not null default '',
  class_name      text        not null default '',
  subject         text        not null default '',
  questions       jsonb       not null default '[]'::jsonb,
  question_count  int         not null default 0,
  marks           numeric     not null default 0,
  pattern         jsonb,
  seen_by         jsonb       not null default '[]'::jsonb,   -- [{id, name, at}]: who on the committee has opened it
  withdrawn       boolean     not null default false,
  created_by      text        not null,
  created_by_name text        not null default '',
  sent_at         timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index if not exists exam_papers_owner_idx on teacher_staff.exam_papers (created_by, sent_at desc);
create index if not exists exam_papers_sent_idx  on teacher_staff.exam_papers (sent_at desc) where not withdrawn;
alter table teacher_staff.exam_papers enable row level security;
revoke all on teacher_staff.exam_papers from anon, authenticated;
grant all on teacher_staff.exam_papers to service_role;
grant usage, select on sequence teacher_staff.exam_papers_id_seq to service_role;

insert into public.help_kb (portal, topic, body, keywords)
select * from (values
  ('teachers', 'Send a question set to the exam committee',
   'Written questions: open Question Bank, choose Creative or Short answer, add the questions to your paper and press Send to exam committee. MCQ: open My sets and press Exam committee on the set. Only the exam committee members, Cord, VP, Admin and a view-only Principal can open it; other teachers cannot. You see who has opened it under Papers, and you can take it back there. The committee finds the sets under Exam Committee, Question papers.',
   'exam committee question paper send share set secret confidential প্রশ্নপত্র পরীক্ষা কমিটি পাঠানো')
) v(portal, topic, body, keywords)
where not exists (select 1 from public.help_kb k where k.topic = v.topic and k.portal = v.portal);
notify pgrst, 'reload schema';
