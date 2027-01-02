-- Creative and short questions: a Bangla Version question and its English Version twin carry the same pair_key,
-- so one tick takes both. Additive.
begin;
alter table teacher_staff.qbank_written add column if not exists pair_key uuid;
create unique index if not exists qbank_written_pair_idx on teacher_staff.qbank_written (pair_key, version) where pair_key is not null;
insert into public.help_kb (portal, topic, body, keywords)
select 'teachers', 'Pair Bangla and English version questions', 'In the Excel template of the Question Bank, write the question twice: one Bangla Version row and one English Version row, with the same code in the Pair column (P1 and P1, P2 and P2). After the import the two are one entry in the list. One tick, or one Add to paper, takes both, and you can make the Bangla paper, the English paper or both together. The two rows need the same class, subject, number of parts or options, and marks.', 'pair bv ev bangla version english version excel template both versions twin question paper জোড়া বাংলা ইংরেজি ভার্সন প্রশ্ন'
where not exists (select 1 from public.help_kb where portal = 'teachers' and topic = 'Pair Bangla and English version questions');
notify pgrst, 'reload schema';
commit;
