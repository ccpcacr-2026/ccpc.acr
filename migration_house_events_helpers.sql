-- Events: everyone may look. Teachers of the committee and its chairman may enter and change; non-teaching users
-- (and anyone outside the committee) only after the committee gives them permission.
alter table teacher_staff.house_competitions add column if not exists helpers jsonb not null default '[]'::jsonb;
notify pgrst, 'reload schema';

update public.help_kb set
  body = 'Open Events & House Points from the side menu. Everyone can look at competitions, results and house points. Teachers of the committee or sub-committee running a competition, its chairman, and Admin, VP and Cord can enter and change things. Non-teaching users, even if they are members, need permission: in the competition, under Who can enter, the committee adds their name. Those who run the committee press New competition, pick the committee or sub-committee and its head (Chairman, Coordinator or Convener), then add events inside it. In an event, each winner is marked 1st, 2nd or 3rd and the points go to that student''s house (3, 2 and 1 unless the competition says otherwise).',
  updated_at = now()
where portal = 'teachers' and topic = 'Events and house points: competitions and results';

insert into public.help_faq (portal, question, q_norm, answer, source, status)
select 'teachers', v.q, v.n, v.a, 'admin', 'approved' from (values
  ('How do I let a teacher enter event participants and results?', 'how do i let a teacher enter event participants and results', 'Open the competition in Events & House Points. Under Who can enter, type the name and press Give permission. That person can then add events, participants and places in that competition. Press the cross to take the permission back.')
) as v(q, n, a)
where not exists (select 1 from public.help_faq f where f.portal = 'teachers' and f.q_norm = v.n);
