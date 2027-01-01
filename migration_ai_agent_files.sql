-- Files sent with a request to the owner's AI Assistant. The file contents are cleared when the request finishes.
alter table public.ai_jobs add column if not exists attachments jsonb;
alter table public.ai_jobs add column if not exists attachment_names text[];
notify pgrst, 'reload schema';
