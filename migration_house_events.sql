-- Events & House Points: a committee (or sub-committee) runs a competition, its events have participants
-- chosen from the student list, and the 1st / 2nd / 3rd places earn points for the student's house.
create table if not exists teacher_staff.house_competitions (
  id bigint generated always as identity primary key,
  committee_id bigint not null,
  name text not null,
  head_title text not null default 'Chairman',
  head_user_id text not null default '',
  description text not null default '',
  held_on date not null default current_date,
  points_first numeric not null default 3,
  points_second numeric not null default 2,
  points_third numeric not null default 1,
  points_participation numeric not null default 0,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by text,
  created_at timestamptz not null default now()
);
create table if not exists teacher_staff.house_events (
  id bigint generated always as identity primary key,
  competition_id bigint not null references teacher_staff.house_competitions (id) on delete cascade,
  name text not null,
  category text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);
create table if not exists teacher_staff.house_event_participants (
  id bigint generated always as identity primary key,
  event_id bigint not null references teacher_staff.house_events (id) on delete cascade,
  student_id text not null,
  student_name text not null default '',
  class text not null default '',
  section text not null default '',
  roll text not null default '',
  group_name text not null default '',
  house text not null default '',
  status text not null default 'listed' check (status in ('listed', 'selected', 'reserve')),
  position smallint check (position in (1, 2, 3)),
  added_by text,
  added_at timestamptz not null default now(),
  unique (event_id, student_id)
);
create index if not exists house_events_competition on teacher_staff.house_events (competition_id);
create index if not exists house_participants_event on teacher_staff.house_event_participants (event_id);
alter table teacher_staff.house_competitions enable row level security;
alter table teacher_staff.house_events enable row level security;
alter table teacher_staff.house_event_participants enable row level security;
grant select, insert, update, delete on teacher_staff.house_competitions, teacher_staff.house_events, teacher_staff.house_event_participants to service_role;
notify pgrst, 'reload schema';

insert into public.help_kb (portal, topic, menu_key, keywords, body) values
('teachers', 'Events and house points: competitions and results', null, 'event competition house points winner 1st 2nd 3rd committee result প্রতিযোগিতা হাউস পয়েন্ট ফলাফল', 'Open Events & House Points from the side menu (committee members, Admin, VP and Cord see it). Press New competition, pick the committee or sub-committee and its head (Chairman, Coordinator or Convener), then add events inside it. In an event, mark each winner 1st, 2nd or 3rd; the points go to that student''s house (3, 2 and 1 unless the competition says otherwise).'),
('teachers', 'Events: adding participants by QR scan or class and roll', null, 'participant add scan qr id card class section roll group selected reserve remove অংশগ্রহণকারী', 'Inside an event, press Scan ID cards and point the camera at each student card, or choose class and section, type one or more roll numbers (and the group if two students share a roll) and press Add. Each name can then be marked Selected or Reserve, or removed.')
on conflict (portal, topic) do update set body = excluded.body, keywords = excluded.keywords, menu_key = excluded.menu_key, active = true, updated_at = now();

insert into public.help_faq (portal, question, q_norm, answer, source, status)
select 'teachers', v.q, v.n, v.a, 'admin', 'approved' from (values
  ('How do I add a competition?', 'how do i add a competition', 'Open Events & House Points, press New competition, choose the committee or sub-committee, its head and the name, then save. After that add its events.'),
  ('How are house points counted?', 'how are house points counted', 'A winner earns points for their house: 1st 3, 2nd 2, 3rd 1. A competition may also give a participation point to the others in an event once its winners are entered. Reserve students get none.'),
  ('How do I add students to an event?', 'how do i add students to an event', 'Open the event and either scan their ID cards, or pick class and section, type the roll numbers and press Add.')
) as v(q, n, a)
where not exists (select 1 from public.help_faq f where f.portal = 'teachers' and f.q_norm = v.n);
