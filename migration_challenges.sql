-- Challenge (Arena): a student challenges a classmate to a quiz duel; the teacher sets the round up.
--
--   student.challenge_rounds     a teacher's round: who may play, the question pool, the rules and dates
--   student.challenges           one duel between two students (once per pair per round)
--   student.challenge_reactions  a preset emoji after a duel
--   student.quizzes.kind         'duel' marks the hidden quiz a duel is played on, so the quiz engine
--                                (timer, grading, points) is reused and the duel never shows in a quiz list
--
-- XP: rows in student.xp_rules (challenge_play, challenge_win, t_challenge); student XP goes to
-- student.xp_ledger (one reward per duel, by ref), teacher XP is worked out in teacher_staff.xp_entries.
-- Used by ccpc-teachers (/api/challenge-admin) and ccpc-students (/api/challenge).
-- Additive and idempotent: safe to run more than once. Access: service_role only.

alter table student.quizzes add column if not exists kind text not null default 'quiz';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'quizzes_kind_check') then
    alter table student.quizzes add constraint quizzes_kind_check check (kind in ('quiz', 'duel'));
  end if;
end $$;

create table if not exists student.challenge_rounds (
  id              bigserial primary key,
  title           text        not null,
  audience        jsonb       not null default '{}'::jsonb,   -- {sections:[{class,section,session}], group}
  subject         text        not null default '',
  chapter         text        not null default '',
  pick_mode       text        not null default 'system' check (pick_mode in ('system', 'student')),
  topics          jsonb       not null default '[]'::jsonb,   -- [{name, question_ids:[..]}] for pick_mode 'student'
  questions       jsonb       not null default '[]'::jsonb,   -- the pool: snapshot with answer keys, never sent to students
  bank_ids        jsonb       not null default '[]'::jsonb,
  per_duel        int         not null default 10 check (per_duel between 3 and 30),
  question_sec    int         not null default 20 check (question_sec between 5 and 300),
  pair_hours      int         not null default 24 check (pair_hours between 1 and 720),  -- time a pair has once a challenge is sent
  max_sent        int         not null default 3  check (max_sent between 1 and 50),     -- challenges one student may send in this round
  live            boolean     not null default true,
  theme           text        not null default 'ocean',
  opens_at        timestamptz,
  closes_at       timestamptz,
  status          text        not null default 'open' check (status in ('draft', 'open', 'paused', 'closed')),
  champions       jsonb       not null default '[]'::jsonb,   -- [{student_id,name,xp}] written when the round is closed
  closed_at       timestamptz,
  created_by      text        not null,
  created_by_name text        not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists challenge_rounds_status_idx on student.challenge_rounds (status);
create index if not exists challenge_rounds_owner_idx  on student.challenge_rounds (created_by);

create table if not exists student.challenges (
  id              bigserial primary key,
  round_id        bigint      not null references student.challenge_rounds(id) on delete cascade,
  challenger_id   text        not null,
  opponent_id     text        not null,
  challenger_name text        not null default '',
  opponent_name   text        not null default '',
  class           text        not null default '',
  section         text        not null default '',
  topic           text        not null default '',
  quiz_id         bigint      references student.quizzes(id) on delete set null,   -- the hidden duel quiz, made when accepted
  question_ids    jsonb       not null default '[]'::jsonb,                       -- the drawn questions, in order, the same for both
  status          text        not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'cancelled', 'done')),
  live            boolean     not null default false,
  live_start_at   timestamptz,
  created_at      timestamptz not null default now(),
  responded_at    timestamptz,
  expires_at      timestamptz not null,
  decided_at      timestamptz,
  winner_id       text,
  draw            boolean     not null default false,
  reason          text        not null default '',
  result          jsonb       not null default '{}'::jsonb,   -- {student_id:{points,correct,time,answered,xp}}
  paid            boolean     not null default false,         -- the XP has been written
  check (challenger_id <> opponent_id)
);
-- A pair meets once per round (a cancelled duel does not count).
create unique index if not exists challenges_pair_uidx on student.challenges
  (round_id, least(challenger_id, opponent_id), greatest(challenger_id, opponent_id)) where status <> 'cancelled';
create index if not exists challenges_round_idx    on student.challenges (round_id);
create index if not exists challenges_challenger_idx on student.challenges (challenger_id);
create index if not exists challenges_opponent_idx   on student.challenges (opponent_id);
create index if not exists challenges_quiz_idx       on student.challenges (quiz_id);

create table if not exists student.challenge_reactions (
  challenge_id bigint      not null references student.challenges(id) on delete cascade,
  student_id   text        not null,
  emoji        text        not null check (emoji in ('🔥', '👏', '😮', 'GG')),
  created_at   timestamptz not null default now(),
  primary key (challenge_id, student_id)
);

-- ── XP rules ──────────────────────────────────────────────────────────────────
insert into student.xp_rules (key, audience, label, xp, daily_cap, active, sort) values
  ('challenge_play', 'student', 'Finish a challenge duel',         5,   50, true, 40),
  ('challenge_win',  'student', 'Win a challenge duel (bonus)',    25, 100, true, 41),
  ('t_challenge',    'teacher', 'A challenge between two of your students is finished', 3, null, true, 40)
on conflict (key) do nothing;

-- ── Student XP: a duel is not an exam. Marks in a duel quiz earn no exam XP. ──
do $$ begin
  if to_regclass('student.xp_entries_base') is null then
    alter view student.xp_entries rename to xp_entries_base;
  end if;
end $$;
create or replace view student.xp_entries as
select b.* from student.xp_entries_base b
where not (b.kind = 'exam' and exists (select 1 from student.quizzes q where q.id::text = b.ref and q.kind = 'duel'));

-- ── Teacher XP: 3 for every finished pair of the teacher's round ──────────────
do $$ begin
  if to_regclass('teacher_staff.xp_entries_base') is null then
    alter view teacher_staff.xp_entries rename to xp_entries_base;
  end if;
end $$;
create or replace view teacher_staff.xp_entries as
select * from teacher_staff.xp_entries_base
union all
select r.created_by as user_id, 't_challenge'::text as kind, ru.xp as xp, c.decided_at as at, c.id::text as ref
from student.challenges c
join student.challenge_rounds r on r.id = c.round_id
join student.xp_rules ru on ru.key = 't_challenge' and ru.audience = 'teacher' and ru.active
join teacher_staff.app_users u on u.user_id = r.created_by
where c.status = 'done' and c.decided_at is not null;

-- ── Access ───────────────────────────────────────────────────────────────────
alter table student.challenge_rounds    enable row level security;
alter table student.challenges          enable row level security;
alter table student.challenge_reactions enable row level security;
revoke all on student.challenge_rounds, student.challenges, student.challenge_reactions from public, anon, authenticated;
grant  all on student.challenge_rounds, student.challenges, student.challenge_reactions to service_role;
revoke all on student.xp_entries, student.xp_entries_base, teacher_staff.xp_entries, teacher_staff.xp_entries_base from public, anon, authenticated;
grant  select on student.xp_entries, student.xp_entries_base, teacher_staff.xp_entries, teacher_staff.xp_entries_base to service_role;
grant  usage, select on all sequences in schema student to service_role;

notify pgrst, 'reload schema';
