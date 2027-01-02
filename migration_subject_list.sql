-- One list of subject names for the whole school (Study Zone Settings > Questions & Lessons), and one spelling:
-- Math, MATH, G.Math and General Mathematics are all "Mathematics"; H.Math and Higher Math are "Higher Mathematics".
-- Every value changed is kept in teacher_staff.subject_fix_backup. Safe to run again. Run as supabase_admin.
begin;

create table if not exists teacher_staff.subject_names (
  id bigint generated always as identity primary key,
  name text not null check (name = btrim(name) and name <> ''),
  aliases text[] not null default '{}',          -- other spellings, lower case; saved as the name
  uses text[] not null default '{study}',        -- study (questions, lesson plans, cards), routine (routine, lesson distribution), exam
  added_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists subject_names_name on teacher_staff.subject_names (lower(name));
alter table teacher_staff.subject_names enable row level security;
revoke all on teacher_staff.subject_names from anon, authenticated;
grant all on teacher_staff.subject_names to service_role;

create table if not exists teacher_staff.subject_fix_backup (src text, row_id text, old text, at timestamptz default now());
alter table teacher_staff.subject_fix_backup enable row level security;
revoke all on teacher_staff.subject_fix_backup from anon, authenticated;
grant all on teacher_staff.subject_fix_backup to service_role;

insert into teacher_staff.subject_names (name, aliases, uses) values
  ('Mathematics', array['math','maths','g.math','g. math','g math','gmath','general math','general maths','general mathematics','গণিত','সাধারণ গণিত'], '{study,routine,exam}'),
  ('Higher Mathematics', array['h.math','h. math','h math','hmath','higher math','higher maths','উচ্চতর গণিত'], '{study,routine,exam}'),
  ('Mathematics Handwriting', array['math handwriting'], '{exam}'),
  ('English for Today', '{}', '{study}')
on conflict do nothing;

-- The listed spelling of a subject; a cell with several ("Library/PS") is read part by part; unknown names stay as they are.
create or replace function teacher_staff.subject_canon(p text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v text := btrim(regexp_replace(normalize(p, NFC), '\s+', ' ', 'g')); hit text;
begin
  if v is null or v = '' then return v; end if;
  select s.name into hit from teacher_staff.subject_names s where lower(s.name) = lower(v) or lower(v) = any (s.aliases)
    order by (lower(s.name) = lower(v)) desc limit 1;
  if hit is not null then return hit; end if;
  if v like '%/%' then
    select string_agg(coalesce((select s.name from teacher_staff.subject_names s where lower(s.name) = lower(btrim(x.part)) or lower(btrim(x.part)) = any (s.aliases)
             order by (lower(s.name) = lower(btrim(x.part))) desc limit 1), btrim(x.part)), '/' order by x.n)
      into v from unnest(string_to_array(v, '/')) with ordinality x(part, n);
  end if;
  return v;
end $$;

-- ── Names already in use ──
with study as (
  select subject s from teacher_staff.lesson_plans union select subject from teacher_staff.lesson_curricula
  union select subject from teacher_staff.qbank_questions union select subject from teacher_staff.qbank_written
  union select subject from student.materials union select subject from student.submissions
  union select unnest(array['Bangla','English','Science','Bangladesh and Global Studies','Islam and Moral Education','Hindu Religion and Moral Education',
    'Buddhist Religion and Moral Education','Christian Religion and Moral Education','Arts and Culture','Digital Technology','Life and Livelihood','Health Protection','ICT',
    'Physics','Chemistry','Biology','Accounting','Finance and Banking','Business Entrepreneurship','Geography and Environment','Economics',
    'History of Bangladesh and World Civilization','Civics and Citizenship','Agricultural Studies','Home Science','Arabic 1st Paper','Arabic 2nd Paper','Quran Majid and Tajweed','Fiqh','Hadith','Music','Fine Arts and Crafts','Statistics',
    'Business Organisation and Management','Logic','Civics','Geography','Psychology'])
), routine as (
  select btrim(x) s from teacher_staff.routine_slots, unnest(string_to_array(subject, '/')) x
  union select btrim(x) from teacher_staff.system_settings, jsonb_path_query(value, '$.pairs[*].*[*]') j, lateral (select j #>> '{}') t(x) where key = 'rotating_subjects'
), every as (
  select teacher_staff.subject_canon(s) s, 'study' u from study union all select teacher_staff.subject_canon(s), 'routine' from routine
  union all select case when name like '%/%' then name else teacher_staff.subject_canon(name) end, 'exam' from exam.subjects
), one as (
  select min(s) filter (where s <> 'English For Today') s, array_agg(distinct u) u from every where btrim(coalesce(s, '')) <> '' group by lower(s)
)
insert into teacher_staff.subject_names as n (name, uses) select s, u from one where s is not null
on conflict (lower(name)) do update set uses = (select array_agg(distinct x) from unnest(n.uses || excluded.uses) x);

-- ── Saved values ──
do $$
declare r record; n bigint;
begin
  for r in select * from (values
    ('teacher_staff.qbank_questions','subject'), ('teacher_staff.qbank_written','subject'), ('teacher_staff.exam_papers','subject'),
    ('teacher_staff.lesson_plans','subject'), ('teacher_staff.lesson_curricula','subject'), ('teacher_staff.student_diary_entries','subject'),
    ('teacher_staff.routine_slots','subject'), ('teacher_staff.routine_adjustments','original_subject'), ('teacher_staff.regular_class_log','subject'),
    ('teacher_staff.exam_routine_papers','subject'), ('teacher_staff.lesson_subject_links','subject_part'), ('teacher_staff.lesson_subject_links','book'),
    ('student.materials','subject'), ('student.submissions','subject'), ('student.quizzes','subject'), ('student.challenge_rounds','subject'),
    ('student.omr_exam_batches','subject'), ('public.ai_usage','subject')) v(t, c)
  loop
    execute format('insert into teacher_staff.subject_fix_backup (src, row_id, old) select %L, id::text, %I from %s where %I is distinct from teacher_staff.subject_canon(%I)', r.t || '.' || r.c, r.c, r.t, r.c, r.c);
    execute format('update %s set %I = teacher_staff.subject_canon(%I) where %I is distinct from teacher_staff.subject_canon(%I)', r.t, r.c, r.c, r.c, r.c);
    get diagnostics n = row_count;
    raise notice '% %: %', r.t, r.c, n;
  end loop;
end $$;
-- the key lesson distribution looks a routine subject up by (normKey in lib/distribute-core.mjs)
update teacher_staff.lesson_subject_links set subject_key = case subject_part when 'Mathematics' then 'mathematics' else 'highermathematics' end
  where subject_part in ('Mathematics', 'Higher Mathematics') and subject_key in ('math', 'gmath', 'hmath');

-- XP history names the lesson's subject: same XP, new spelling
update student.xp_log set ref = replace(ref, ' · English For Today · ', ' · English for Today · ') where kind = 't_lesson_import' and ref like '% · English For Today · %';
update student.xp_log set ref = regexp_replace(ref, '^([^|]*)\|(G\.)?Math\|', '\1|Mathematics|') where kind = 't_lesson' and ref ~ '^[^|]*\|(G\.)?Math\|';
update student.xp_log set ref = regexp_replace(ref, '^([^|]*)\|English For Today\|', '\1|English for Today|') where kind = 't_lesson' and ref ~ '^[^|]*\|English For Today\|';

-- automatic posts and notices that quote a subject
update teacher_staff.forum_posts set body = regexp_replace(body, ' · (G\.)?Math\M', ' · Mathematics'),
    data = case when data ->> 'key' ~ ':Math$' then jsonb_set(data, '{key}', to_jsonb(regexp_replace(data ->> 'key', ':Math$', ':Mathematics'))) else data end
  where is_system and body ~ ' · (G\.)?Math\M';
update teacher_staff.notifications set message = replace(replace(message, ';G.Math)', ';Mathematics)'), ';H.Math)', ';Higher Mathematics)'),
    data = replace(replace(data::text, ';G.Math"', ';Mathematics"'), ';H.Math"', ';Higher Mathematics"')::jsonb
  where message ~ ';[GH]\.Math\)';
update public.help_kb set body = replace(body, '(for example Math)', '(for example Mathematics)') where body like '%(for example Math)%';

-- earlier years' results: "Higher Math" and "Higher Math (4th)"
insert into teacher_staff.subject_fix_backup (src, row_id, old) select 'student.class_records.subjects', id::text, 'Higher Math' from student.class_records where subjects::text ~ '"Higher Math( \(4th\))?"';
update student.class_records set subjects = regexp_replace(subjects::text, '"Higher Math( \(4th\))?"', '"Higher Mathematics\1"', 'g')::jsonb where subjects::text ~ '"Higher Math( \(4th\))?"';

-- ── Exam subjects: General Mathematics joins Mathematics, the unused copies go ──
do $$
declare keep bigint; gen bigint; dead bigint[];
begin
  select id into keep from exam.subjects where name = 'Mathematics';
  select id into gen from exam.subjects where name = 'General Mathematics';
  if keep is not null and gen is not null then
    if exists (select 1 from exam.exam_marks where subject_id = gen) or exists (select 1 from exam.exam_entry_sheets where subject_id = gen) then raise exception 'General Mathematics already has marks'; end if;
    insert into teacher_staff.subject_fix_backup (src, row_id, old)
      select 'exam.subject_components', id::text, gen::text from exam.subject_components where subject_id = gen union all
      select 'exam.subject_pattern_map', id::text, gen::text from exam.subject_pattern_map where subject_id = gen union all
      select 'exam.subject_teachers', id::text, gen::text from exam.subject_teachers where subject_id = gen union all
      select 'exam.subject_name_ref', id::text, gen::text from exam.subject_name_ref where subject_id = gen union all
      select 'exam.routine_subject_map', code, gen::text from exam.routine_subject_map where subject_id = gen;
    update exam.subject_components set subject_id = keep where subject_id = gen;
    update exam.subject_pattern_map set subject_id = keep where subject_id = gen;
    update exam.subject_teachers set subject_id = keep where subject_id = gen;
    update exam.subject_name_ref set subject_id = keep where subject_id = gen;
    update exam.routine_subject_map set subject_id = keep where subject_id = gen;
  end if;
  select array_agg(s.id) into dead from exam.subjects s where s.name in ('MATH', 'H Math', 'General Mathematics')
    and not exists (select 1 from exam.exam_marks x where x.subject_id = s.id) and not exists (select 1 from exam.exam_entry_sheets x where x.subject_id = s.id)
    and not exists (select 1 from exam.subject_components x where x.subject_id = s.id) and not exists (select 1 from exam.subject_pattern_map x where x.subject_id = s.id)
    and not exists (select 1 from exam.subject_teachers x where x.subject_id = s.id) and not exists (select 1 from exam.routine_subject_map x where x.subject_id = s.id)
    and not exists (select 1 from exam.subject_name_ref x where x.subject_id = s.id);
  insert into teacher_staff.subject_fix_backup (src, row_id, old) select 'exam.subjects', id::text, name from exam.subjects where id = any (dead) or name = 'Math Handwriting';
  delete from exam.subjects where id = any (dead);
  update exam.subjects set name = 'Mathematics Handwriting' where name = 'Math Handwriting';
end $$;
insert into teacher_staff.subject_fix_backup (src, row_id, old) select 'exam.subject_name_ref.name', id::text, name from exam.subject_name_ref where name ~ '\mMath\M|^General Mathematics$|^সাধারণ গণিত$';
update exam.subject_name_ref set name = case name when 'General Mathematics' then 'Mathematics' when 'সাধারণ গণিত' then 'গণিত' else regexp_replace(name, '\mMath\M', 'Mathematics') end
  where name ~ '\mMath\M|^General Mathematics$|^সাধারণ গণিত$';

-- ── From now on: every save takes the listed spelling; 'listed' tables also refuse a name that is not on the list ──
create or replace function teacher_staff.subject_fix() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.subject is not distinct from old.subject then return new; end if;
  new.subject := teacher_staff.subject_canon(new.subject);
  if tg_nargs > 0 and coalesce(new.subject, '') <> '' and not exists (select 1 from teacher_staff.subject_names where name = new.subject) then
    raise exception 'Subject "%" is not on the subject list. Choose one from the list, or ask an Admin to add it in Study Zone Settings.', left(new.subject, 80);
  end if;
  return new;
end $$;
revoke all on function teacher_staff.subject_canon(text), teacher_staff.subject_fix() from public, anon, authenticated;
grant execute on function teacher_staff.subject_canon(text) to service_role;
do $$
declare t text;
begin
  foreach t in array array['teacher_staff.qbank_questions','teacher_staff.qbank_written','teacher_staff.lesson_plans','teacher_staff.lesson_curricula','teacher_staff.student_diary_entries','student.materials','student.submissions'] loop
    execute format('drop trigger if exists subject_fix on %s', t);
    execute format('create trigger subject_fix before insert or update of subject on %s for each row execute function teacher_staff.subject_fix(''listed'')', t);
  end loop;
  foreach t in array array['teacher_staff.routine_slots','teacher_staff.exam_papers','teacher_staff.exam_routine_papers','student.quizzes','student.challenge_rounds','student.omr_exam_batches'] loop
    execute format('drop trigger if exists subject_fix on %s', t);
    execute format('create trigger subject_fix before insert or update of subject on %s for each row execute function teacher_staff.subject_fix()', t);
  end loop;
end $$;

insert into public.help_kb (portal, topic, body, keywords)
select 'teachers', 'Add a subject to the subject lists', 'Subjects are chosen from a list everywhere; nobody types them. An Admin adds one in Study Zone Settings > Questions & Lessons: type the name, tick where it is used (questions and lessons, routine, exams) and press Add subject. Untick a use to hide the subject there.', 'subject list dropdown add new subject missing subject mathematics বিষয় যোগ'
where not exists (select 1 from public.help_kb where portal = 'teachers' and topic = 'Add a subject to the subject lists');
notify pgrst, 'reload schema';
commit;
