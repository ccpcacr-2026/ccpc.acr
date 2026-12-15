-- Gyany: Bangla words for the help topics, so a question written in Bangla finds the right topic.
-- Additive and safe to run twice (a topic that already has its first Bangla word is left alone).
-- Admins can edit these under Gyany Help Chat > Help topics > keywords.
with bn(topic, kw) as (values
  ('Routine','রুটিন ক্লাসরুটিন সময়সূচি পিরিয়ড টাইমটেবিল'),
  ('My Class','আমার ক্লাস শিক্ষার্থী ছাত্র ছাত্রী তালিকা শাখা'),
  ('My Lesson Plan','পাঠ পরিকল্পনা লেসন প্ল্যান পরিকল্পনা'),
  ('Import lesson plans from NotebookLM','নোটবুকএলএম ইমপোর্ট লেসন প্ল্যান'),
  ('My Payslips','বেতন পেস্লিপ পেসলিপ বেতনের স্লিপ'),
  ('Payroll and Accounts','বেতন হিসাব পে-রোল'),
  ('My profile','প্রোফাইল ছবি আমার তথ্য'),
  ('Calendar','ক্যালেন্ডার ছুটি দিনপঞ্জি'),
  ('Announcements','ঘোষণা নোটিশ বিজ্ঞপ্তি'),
  ('Messages','বার্তা মেসেজ'),
  ('Notifications','নোটিফিকেশন বিজ্ঞপ্তি'),
  ('Quizzes','কুইজ পরীক্ষা'),
  ('Question Bank','প্রশ্নব্যাংক প্রশ্ন'),
  ('Flashcards','ফ্ল্যাশকার্ড কার্ড'),
  ('Challenges','চ্যালেঞ্জ প্রতিযোগিতা'),
  ('OMR Results','ওএমআর ফলাফল রেজাল্ট'),
  ('Seat plan printing','সিট প্ল্যান আসন পরীক্ষা কক্ষ'),
  ('Admission','ভর্তি আবেদন'),
  ('ID Card Process','আইডি কার্ড পরিচয়পত্র'),
  ('Inventory','ইনভেন্টরি মালামাল সামগ্রী'),
  ('Bus Tracker','বাস ট্র্যাকার বাসের অবস্থান'),
  ('Transport','পরিবহন বাস'),
  ('Clubs','ক্লাব'),
  ('Forum','ফোরাম আলোচনা'),
  ('NCTB Books','এনসিটিবি বই পাঠ্যবই'),
  ('Study Material','পড়ার উপকরণ স্টাডি ম্যাটেরিয়াল'),
  ('XP and Leaderboard','পয়েন্ট এক্সপি লিডারবোর্ড র‍্যাংক'),
  ('Rewards Shop','পুরস্কার দোকান শপ'),
  ('SMS Export','এসএমএস মোবাইল নম্বর'),
  ('Signing in and out','লগইন লগআউট পাসওয়ার্ড প্রবেশ'),
  ('Help chat (Gyany)','জ্ঞানী হেল্প চ্যাট'),
  ('Side menu and finding a screen','মেনু স্ক্রিন খুঁজে'),
  ('Users Directory','ব্যবহারকারী তালিকা'),
  ('Administration','প্রশাসন কমিটি'),
  ('My Assignments','দায়িত্ব কমিটি দায়িত্ব'),
  ('Analyse SSC Result','এসএসসি ফলাফল বিশ্লেষণ'),
  ('Study Zone Settings','স্টাডি জোন সেটিংস'),
  ('Module Access and Permission Control','অনুমতি মডিউল'),
  ('Student Portal management','শিক্ষার্থী পোর্টাল'),
  ('Attendance','হাজিরা উপস্থিতি অনুপস্থিত'),
  ('Diary','ডায়েরি বাড়ির কাজ হোমওয়ার্ক'),
  ('Wallet','ওয়ালেট টাকা'),
  ('Fees and Dues','ফি বকেয়া বেতন'),
  ('Canteen','ক্যান্টিন খাবার'),
  ('Stationary','স্টেশনারি'),
  ('Teacher Directory','শিক্ষক তালিকা'),
  ('Live Bus Tracking','বাস অবস্থান'),
  ('Study Zone','স্টাডি জোন'),
  ('Library in Study Zone','লাইব্রেরি বই'),
  ('Playing a quiz','কুইজ খেলা'),
  ('Study cards','স্টাডি কার্ড ফ্ল্যাশকার্ড'),
  ('Create in Study Zone','তৈরি'),
  ('Badges and ranks','ব্যাজ র‍্যাংক'),
  ('Arena (challenge a classmate)','এরিনা চ্যালেঞ্জ'),
  ('XP, levels and Gyanix','এক্সপি লেভেল জ্ঞানিক্স'),
  ('Marks and results','নম্বর ফলাফল রেজাল্ট মার্কস'),
  ('Personal Hub and my profile','প্রোফাইল তথ্য')
)
update public.help_kb k
   set keywords = btrim(coalesce(k.keywords, '') || ' ' || bn.kw)
  from bn
 where k.topic = bn.topic
   and position(split_part(bn.kw, ' ', 1) in coalesce(k.keywords, '')) = 0;

-- One more topic: the System screen (its tabs are what a school Admin sees there).
insert into public.help_kb (portal, topic, body, keywords, active)
values ('teachers', 'System',
  'System is an Admin screen with tabs: Users (people and their roles), Register, Module Access (which role sees which screen), Per-person Access, Profile Privacy, Routine Settings and AI Lesson Plans (which AI is used and how many drafts each teacher may make). Pick a tab, change a setting and press Save.',
  'system admin users register roles access module permission profile privacy settings ai keys সিস্টেম অ্যাডমিন ব্যবহারকারী',
  true)
on conflict (portal, topic) do nothing;
