-- College routine subjects written the way the school routine writes them (full names instead of the PDF's codes),
-- so lesson plans, teacher routines and printouts use the same words in both sections. Honours codes are left as they are.
-- Codes that are not certain are expanded as: MATH -> H.Math (higher math, like the school), FBI -> Finance & Banking,
-- BOM -> Business Org. & Mgt, IHIS -> Islamic History, ED stays "ED" (the PDF does not say what it stands for).
begin;
update teacher_staff.routine_slots s
set subject = coalesce((
  select string_agg(coalesce(m.full_name, p.part), '/' order by p.ord)
  from unnest(string_to_array(s.subject, '/')) with ordinality p(part, ord)
  left join (values
    ('ACC','Accounting'),('BAN','Bangla'),('BIO','Biology'),('BOM','Business Org. & Mgt'),('CHEM','Chemistry'),
    ('CIVICS','Civics'),('ECO','Economics'),('ENG','English'),('FBI','Finance & Banking'),('ICT','ICT'),
    ('IHIS','Islamic History'),('LIBGAME','Library/Games'),('LOGIC','Logic'),('MATH','H.Math'),('PHY','Physics'),
    ('PRACPCB','Practical'),('PSY','Psychology'),('STAT','Statistics')
  ) m(code, full_name) on m.code = p.part
), s.subject)
where s.section = 'college';
commit;
