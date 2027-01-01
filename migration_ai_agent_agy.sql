-- Antigravity (agy) as a second engine of the owner's AI Assistant.
alter table public.ai_jobs drop constraint if exists ai_jobs_engine_check;
alter table public.ai_jobs add constraint ai_jobs_engine_check check (engine in ('claude', 'agy'));
