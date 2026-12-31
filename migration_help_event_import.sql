insert into public.help_faq (portal, question, q_norm, answer, source, status)
select 'teachers', v.q, v.n, v.a, 'admin', 'approved' from (values
  ('How do I create events from a PDF or photo?', 'how do i create events from a pdf or photo', 'The Super Admin opens Events & House Points and presses From PDF / photo (or the same button inside an event). Choose the programme or take photos, let Gemini read it, check the committees and the events and competitions, then press Create.')
) as v(q, n, a)
where not exists (select 1 from public.help_faq f where f.portal = 'teachers' and f.q_norm = v.n);
