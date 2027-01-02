-- Question bank for written questions: creative (CQ: a stem and its parts) and short-answer questions.
-- Additive and safe to run again. Answers live here, so only the server (service_role) may read it.
create table if not exists teacher_staff.qbank_written (
  id              bigserial primary key,
  kind            text        not null check (kind in ('cq','sq')),
  class_name      text        not null,
  subject         text        not null,
  version         text,
  chapter         text        not null,
  topic           text        not null default '',
  section         text        not null default '',            -- the board's group: বীজগণিত, গদ্য, ব্যাংকিং ...
  stem            text        not null default '',            -- CQ: the উদ্দীপক. SQ: empty
  image           text,
  parts           jsonb       not null default '[]'::jsonb,   -- [{text, image, level, marks, answer}]; an SQ has one
  marks           numeric     not null default 0,
  source          text        not null default '',            -- "ঢাকা বোর্ড ২০২৪", "Half Yearly 2026", a book ...
  difficulty      text        not null default '' check (difficulty in ('','easy','medium','hard')),
  search_text     text        not null default '',
  is_shared       boolean     not null default false,
  created_by      text        not null,
  created_by_name text        not null default '',
  copied_from     bigint,
  used_count      int         not null default 0,
  last_used_at    timestamptz,
  archived        boolean     not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists qbank_written_owner_idx on teacher_staff.qbank_written (created_by, kind) where not archived;
create index if not exists qbank_written_tags_idx  on teacher_staff.qbank_written (kind, class_name, subject) where not archived;
alter table teacher_staff.qbank_written enable row level security;
revoke all on teacher_staff.qbank_written from anon, authenticated;
grant all on teacher_staff.qbank_written to service_role;
grant usage, select on sequence teacher_staff.qbank_written_id_seq to service_role;

insert into public.help_kb (portal, topic, body, keywords)
select * from (values
  ('teachers', 'Creative and short-answer question bank',
   'Open Question Bank and choose Creative or Short answer at the top. Press New question, pick class, subject and chapter, then write the stem and its parts; the marks are filled in the board way and you can change them. A question is private until you share it. Tick questions and press Make question paper: it checks them against the board pattern and gives a Word file or a print. You can also add many at once with Import Excel.',
   'creative question cq srijonshil sq short answer bank stem uddipok paper সৃজনশীল সংক্ষিপ্ত প্রশ্ন উদ্দীপক প্রশ্নব্যাংক প্রশ্নপত্র')
) v(portal, topic, body, keywords)
where not exists (select 1 from public.help_kb k where k.topic = v.topic and k.portal = v.portal);
notify pgrst, 'reload schema';
