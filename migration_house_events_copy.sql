-- Help text: the button is now "New event / competition", and events, competitions and committees can be duplicated.
update public.help_kb set body = replace(body, 'press New competition,', 'press New event / competition,'), updated_at = now()
where portal = 'teachers' and body like '%press New competition,%';
update public.help_faq set answer = replace(answer, 'press New competition,', 'press New event / competition,')
where portal = 'teachers' and answer like '%press New competition,%';
insert into public.help_faq (portal, question, q_norm, answer, source, status)
select 'teachers', v.q, v.n, v.a, 'admin', 'approved' from (values
  ('How do I copy an event, competition or committee?', 'how do i copy an event competition or committee', 'In Events & House Points, press Duplicate on a competition (all its events come with it) or Copy event inside one; you choose whether the student lists are copied too. For a committee, go to Administration, Committees, and press Duplicate; then rename it with Edit.')
) as v(q, n, a)
where not exists (select 1 from public.help_faq f where f.portal = 'teachers' and f.q_norm = v.n);
