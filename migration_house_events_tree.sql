-- Events and competitions can sit inside one another. Participants belong to the item itself; an event has no
-- places, a competition does. (house_events is no longer used; it held nothing when this was made.)
alter table teacher_staff.house_competitions
  add column if not exists kind text not null default 'competition' check (kind in ('event', 'competition')),
  add column if not exists parent_id bigint references teacher_staff.house_competitions (id) on delete cascade;
alter table teacher_staff.house_event_participants
  add column if not exists node_id bigint references teacher_staff.house_competitions (id) on delete cascade,
  add column if not exists tags jsonb not null default '[]'::jsonb,
  alter column event_id drop not null;
create unique index if not exists house_participants_node_student on teacher_staff.house_event_participants (node_id, student_id);
create index if not exists house_competitions_parent on teacher_staff.house_competitions (parent_id);
notify pgrst, 'reload schema';

update public.help_kb set updated_at = now(), body = 'Open Events & House Points from the side menu; everyone can look. Press New event / competition and choose the type. An event has participants only; a competition also has 1st, 2nd and 3rd places that give house points. Either can be made inside the other. Teachers of the committee or sub-committee, its chairman, and Admin, VP and Cord can enter and change; others need permission given under Who can enter.'
where portal = 'teachers' and topic = 'Events and house points: competitions and results';
update public.help_kb set updated_at = now(), body = 'Inside an event or competition press Scan QR (or Tap NFC cards) and go card after card until you press stop. You can also type a student ID, or choose class and section and type roll numbers. Use the search box and filters to find people, tick them to select, reserve, put in your own category or remove, and export to Excel or PDF with phone numbers and a remarks column.'
where portal = 'teachers' and topic = 'Events: adding participants by QR scan or class and roll';
update public.help_faq set answer = 'Open Events & House Points, press New event / competition, choose the type, the committee and the name, then save. You can add more events or competitions inside it.'
where portal = 'teachers' and q_norm = 'how do i add a competition';
update public.help_faq set answer = 'Open the event or competition and press Scan QR or Tap NFC cards, then go card after card until you stop; or pick class and section, type the roll numbers and press Add.'
where portal = 'teachers' and q_norm = 'how do i add students to an event';
insert into public.help_faq (portal, question, q_norm, answer, source, status)
select 'teachers', v.q, v.n, v.a, 'admin', 'approved' from (values
  ('How do I export the participants of an event?', 'how do i export the participants of an event', 'Open the event or competition, filter or tick the people you want (or leave all), then press Excel or Print / PDF. The sheet has name, class, ID, section, roll, house, phone numbers and a remarks column.')
) as v(q, n, a)
where not exists (select 1 from public.help_faq f where f.portal = 'teachers' and f.q_norm = v.n);
