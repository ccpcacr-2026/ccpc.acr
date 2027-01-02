// Writes migration_book_chapters.sql from data/book-chapters-2027.txt and data/book-chapter-aliases.txt.
// Next year: edit the two files, change YEAR, run  node scripts/book-chapters-sql.mjs  and run the SQL again.
import fs from 'node:fs';
import { parseList, addAliases } from '../lib/book-chapters.mjs';
const YEAR = 2027, at = f => new URL('../' + f, import.meta.url);
const rows = addAliases(parseList(fs.readFileSync(at(`data/book-chapters-${YEAR}.txt`), 'utf8')), fs.readFileSync(at('data/book-chapter-aliases.txt'), 'utf8'));
const q = s => (s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
fs.writeFileSync(at('migration_book_chapters.sql'), `-- The official chapters of the NCTB books, one row a chapter with its Bangla and English title. Made by scripts/book-chapters-sql.mjs.
-- Lesson plans, syllabus and questions are saved with these names (lib/book-chapters.mjs). Safe to run again. Run as supabase_admin.
begin;
create table if not exists teacher_staff.book_chapters (
  id bigint generated always as identity primary key,
  class_name text not null, book text not null, position int not null,
  kind text not null, no int not null, name_bn text, name_en text,
  aliases text[] not null default '{}',             -- other wordings of the title, in the form they are compared
  year int not null, updated_at timestamptz not null default now(),
  check (name_bn is not null or name_en is not null), unique (class_name, book, position)
);
alter table teacher_staff.book_chapters enable row level security;
revoke all on teacher_staff.book_chapters from anon, authenticated;
grant all on teacher_staff.book_chapters to service_role;

-- What a clean-up changed, so that it can be put back.
create table if not exists teacher_staff.chapter_fix_backup (src text not null, row_id bigint not null, old_chapter text, old_refs jsonb, at timestamptz not null default now());
alter table teacher_staff.chapter_fix_backup enable row level security;
revoke all on teacher_staff.chapter_fix_backup from anon, authenticated;
grant all on teacher_staff.chapter_fix_backup to service_role;

delete from teacher_staff.book_chapters;
insert into teacher_staff.book_chapters (class_name, book, position, kind, no, name_bn, name_en, aliases, year) values
${rows.map(r => `(${[q(r.class_name), q(r.book), r.position, q(r.kind), r.no, q(r.name_bn), q(r.name_en), r.aliases ? `array[${r.aliases.map(q).join(',')}]` : `'{}'`, YEAR].join(', ')})`).join(',\n')};
commit;
notify pgrst, 'reload schema';
`);
console.log(rows.length, 'chapters in', new Set(rows.map(r => r.class_name + r.book)).size, 'books');
