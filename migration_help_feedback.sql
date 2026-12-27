-- Gyany: "Did this solve your problem?" answers, and web answers to general questions (source 'general').
alter table public.help_log add column if not exists feedback text;
alter table public.help_log drop constraint if exists help_log_source_check;
alter table public.help_log add constraint help_log_source_check
  check (source = any (array['faq','topic','ai','unknown','refused','limit','error','suggestion','chat','general']));
