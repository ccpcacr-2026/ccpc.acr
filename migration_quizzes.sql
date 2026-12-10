-- Question Bank & Quizzes.
--
--   teacher_staff.qbank_questions  the question bank (teacher-only data, next to lesson_plans)
--   student.quizzes                a quiz: settings + a SNAPSHOT of its questions (with answer keys)
--   student.quiz_attempts          one row per student per attempt
--   student.quiz_views             participation log (listed / opened), so "never opened" is provable
--   teacher_staff.qbank_sets       a teacher's saved question sets (may be unfinished)
--   storage bucket "quiz"          question and option pictures
--   storage bucket "quiz-media"    short videos and animations used as question stems
--
-- Used by ccpc-teachers (/api/quiz-admin) and ccpc-students (/api/portal).
-- Additive and idempotent: safe to run more than once.
--
-- Access: row level security is ON with NO policy and anon/authenticated are
-- revoked, because answer keys live in these tables. service_role (the only
-- role either app uses) has BYPASSRLS, so it is unaffected.

-- ── Question bank ────────────────────────────────────────────────────────────
create table if not exists teacher_staff.qbank_questions (
  id              bigserial primary key,
  class_name      text        not null,
  subject         text        not null,
  chapter         text        not null,
  topic           text        not null,
  type            text        not null default 'single' check (type in ('single','multi')),
  text            text        not null default '',
  image           text,
  options         jsonb       not null default '[]'::jsonb,   -- [{id,text,image}]
  correct         jsonb       not null default '[]'::jsonb,   -- [option ids]
  marks           numeric     not null default 1,
  explanation     text        not null default '',
  fixed_order     boolean     not null default false,
  time_sec        int,
  is_shared       boolean     not null default false,         -- "available to other teachers"
  created_by      text        not null,                       -- teacher_staff.app_users user_id
  created_by_name text        not null default '',
  forked_from_id  bigint,
  used_count      int         not null default 0,
  last_used_at    timestamptz,
  archived        boolean     not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists qbank_questions_tags_idx  on teacher_staff.qbank_questions (class_name, subject, chapter, topic);
create index if not exists qbank_questions_owner_idx on teacher_staff.qbank_questions (created_by);
create index if not exists qbank_questions_shared_idx on teacher_staff.qbank_questions (is_shared) where is_shared;

-- ── Quizzes ──────────────────────────────────────────────────────────────────
create table if not exists student.quizzes (
  id                bigserial primary key,
  title             text        not null,
  quiz_type         text        not null default 'post_lesson' check (quiz_type in ('preparatory','post_lesson')),
  subject           text        not null default '',
  chapter           text        not null default '',
  topics            text        not null default '',
  class_dates       jsonb       not null default '[]'::jsonb,
  lesson_plan_ids   jsonb       not null default '[]'::jsonb,
  instructions      text        not null default '',
  audience          jsonb       not null default '{}'::jsonb,  -- {mode, sections:[{class,section}], group, session, student_ids}
  questions         jsonb       not null default '[]'::jsonb,  -- snapshot incl. answer keys; never sent to students before review
  bank_ids          jsonb       not null default '[]'::jsonb,
  question_count    int         not null default 0,
  total_marks       numeric     not null default 0,
  draw_count        int,                                        -- n of m; null = all
  balance_topics    boolean     not null default false,
  opens_at          timestamptz,
  closes_at         timestamptz,
  timer_mode        text        not null default 'quiz' check (timer_mode in ('none','quiz','per_question')),
  time_limit_min    numeric,
  question_time_sec int         not null default 30,
  max_attempts      int         default 1,                      -- null = unlimited
  extra_attempts    jsonb       not null default '{}'::jsonb,   -- {student_id: n}
  score_policy      text        not null default 'best' check (score_policy in ('best','latest','average')),
  shuffle_questions boolean     not null default true,
  shuffle_options   boolean     not null default true,
  negative_mark     numeric     not null default 0,
  option_labels     text        not null default 'ABCD',
  result_visibility text        not null default 'immediate' check (result_visibility in ('immediate','after_close','manual')),
  results_released  boolean     not null default false,
  show_answers      text        not null default 'after_close' check (show_answers in ('never','after_submit','after_close')),
  leaderboard       text        not null default 'top10' check (leaderboard in ('off','top10','full')),
  theme             text        not null default 'ocean',
  feedback_mode     text        not null default 'end' check (feedback_mode in ('end','instant')),
  lifelines         int         not null default 0,
  rank_by           text        not null default 'points' check (rank_by in ('points','marks')),
  status            text        not null default 'draft' check (status in ('draft','published','closed')),
  published_at      timestamptz,
  closed_at         timestamptz,
  archived          boolean     not null default false,
  created_by        text        not null,
  created_by_name   text        not null default '',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists quizzes_status_idx on student.quizzes (status, archived);
create index if not exists quizzes_owner_idx  on student.quizzes (created_by);

-- ── Attempts ─────────────────────────────────────────────────────────────────
create table if not exists student.quiz_attempts (
  id               bigserial primary key,
  quiz_id          bigint      not null references student.quizzes(id) on delete cascade,
  student_id       text        not null,
  attempt_no       int         not null,
  student_name     text        not null default '',
  class            text        not null default '',
  section          text        not null default '',
  roll             text        not null default '',
  "group"          text        not null default '',
  session          text        not null default '',
  question_ids     jsonb       not null default '[]'::jsonb,   -- drawn questions, in the order shown
  option_orders    jsonb       not null default '{}'::jsonb,
  answers          jsonb       not null default '{}'::jsonb,   -- {question_id: [option ids]}
  question_times   jsonb       not null default '{}'::jsonb,   -- {question_id: seconds}
  started_at       timestamptz not null default now(),
  deadline_at      timestamptz,
  submitted_at     timestamptz,
  last_saved_at    timestamptz,
  status           text        not null default 'in_progress' check (status in ('in_progress','submitted','auto_submitted')),
  q_index          int         not null default 0,             -- current question (forward-only modes)
  q_started_at     timestamptz,
  score            numeric,
  total            numeric,
  percent          numeric,
  correct_count    int,
  wrong_count      int,
  skipped_count    int,
  time_taken_sec   int,
  focus_lost_count int         not null default 0,
  points           int         not null default 0,
  best_streak      int         not null default 0,
  lifelines_used   jsonb       not null default '{}'::jsonb,   -- {question_id: [hidden option ids]}
  unique (quiz_id, student_id, attempt_no)
);
-- One live attempt per student per quiz (also stops a double tap from starting two).
create unique index if not exists quiz_attempts_one_live on student.quiz_attempts (quiz_id, student_id) where status = 'in_progress';
create index if not exists quiz_attempts_quiz_idx    on student.quiz_attempts (quiz_id);
create index if not exists quiz_attempts_student_idx on student.quiz_attempts (student_id);

-- ── Participation log ────────────────────────────────────────────────────────
create table if not exists student.quiz_views (
  quiz_id         bigint      not null references student.quizzes(id) on delete cascade,
  student_id      text        not null,
  first_listed_at timestamptz not null default now(),
  first_opened_at timestamptz,
  last_opened_at  timestamptz,
  open_count      int         not null default 0,
  primary key (quiz_id, student_id)
);

-- ── Saved question sets ──────────────────────────────────────────────────────
-- A named group of questions a teacher keeps to finish or use later. Items may
-- be incomplete; they join the bank only when the teacher saves them to it.
create table if not exists teacher_staff.qbank_sets (
  id              bigserial primary key,
  name            text        not null,
  header          jsonb       not null default '{}'::jsonb,   -- class/subject/chapter/topic switches
  items           jsonb       not null default '[]'::jsonb,   -- questions, or {bank_id, ref:true} for others' questions
  question_count  int         not null default 0,
  ready_count     int         not null default 0,
  created_by      text        not null,
  created_by_name text        not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists qbank_sets_owner_idx on teacher_staff.qbank_sets (created_by);

-- A video or animation as the question stem: {type,url,vid,start,end,watch_sec}.
alter table teacher_staff.qbank_questions add column if not exists media jsonb;

-- ── Access ───────────────────────────────────────────────────────────────────
alter table teacher_staff.qbank_questions enable row level security;
alter table student.quizzes               enable row level security;
alter table student.quiz_attempts         enable row level security;
alter table student.quiz_views            enable row level security;
alter table teacher_staff.qbank_sets      enable row level security;

revoke all on teacher_staff.qbank_questions, student.quizzes, student.quiz_attempts, student.quiz_views from anon, authenticated;
grant  all on teacher_staff.qbank_questions, student.quizzes, student.quiz_attempts, student.quiz_views to service_role;
revoke all on teacher_staff.qbank_sets from anon, authenticated;
grant  all on teacher_staff.qbank_sets to service_role;
grant usage, select on all sequences in schema student       to service_role;
grant usage, select on all sequences in schema teacher_staff to service_role;

-- ── Pictures ─────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quiz', 'quiz', true, 307200, array['image/*'])
on conflict (id) do nothing;

-- ── Videos and animations ────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quiz-media', 'quiz-media', true, 26214400, array['video/mp4','video/webm','image/gif','image/webp'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
