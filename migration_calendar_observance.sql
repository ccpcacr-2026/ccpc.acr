-- Google's per-country holiday feed actually publishes two kinds of day in
-- one feed: real public holidays (a day off) and "observances" it merely
-- notes (Mother's Day, Valentine's Day, Ashtami, etc. — per that feed's own
-- DESCRIPTION field) that aren't holidays at all. The sync already pulled
-- both kinds in under one event_type('holiday') with no way to tell them
-- apart. This flag lets the dashboard/calendar distinguish them without
-- touching the existing event_type CHECK constraint.
alter table teacher_staff.calendar_events
  add column if not exists is_observance boolean not null default false;

notify pgrst, 'reload schema';
