-- Gyany: greetings and small talk are saved too (source 'chat'), so the AI & Gyany admin can read a whole conversation.
-- Only widens the allowed values of help_log.source; no row is changed.
begin;
alter table public.help_log drop constraint if exists help_log_source_check;
alter table public.help_log add constraint help_log_source_check
  check (source = any (array['faq','topic','ai','unknown','refused','limit','error','suggestion','chat']));
commit;
