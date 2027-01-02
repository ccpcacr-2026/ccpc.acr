-- Gyany's two "NCTB Books" topics: the 2027 books, and Class Eleven and Twelve.
begin;
update public.help_kb set updated_at = now(), body = 'NCTB Books holds the official 2027 books from Class One to Class Twelve. Choose a class and a language (বাংলা or English); each link opens the official PDF from NCTB. For Class Eleven and Twelve, NCTB publishes only Bangla Shahittopath, Bangla Shohopath, English for Today and ICT; the other subjects use approved books from private publishers. There are also National Curriculum (Syllabus) documents by level (Pre-primary, Primary, Secondary, Higher Secondary) and Official Publications & Notices.'
 where id = 22 and topic = 'NCTB Books';
update public.help_kb set updated_at = now(), body = 'NCTB Books holds the official 2027 textbooks from Class One to Class Twelve. Choose your class, then tap বাংলা or English beside a subject to read the book on your phone or computer. For Class Eleven and Twelve, NCTB publishes only Bangla Shahittopath, Bangla Shohopath, English for Today and ICT.'
 where id = 51 and topic = 'NCTB Books';
commit;
