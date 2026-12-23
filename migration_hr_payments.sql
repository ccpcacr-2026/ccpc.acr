-- Application fee by SSLCommerz. Additive only.
-- hr_circulars.fee: the application fee in BDT (0 = free). hr_applications.payment_state: none (free), due (waiting for payment), paid.
-- hr_payments: one row per payment attempt. The row exists before the applicant is sent to the gateway, tran_id is unique, and val_id is unique so one
--   payment can only settle once however many times the gateway calls back. raw keeps the last answer of the gateway's validation API.
-- hr_payment_log: every callback and every call to the gateway, stored as it arrived, for audit and for finding a missing payment.

alter table teacher_staff.hr_circulars    add column if not exists fee numeric(10,2) not null default 0 check (fee >= 0);
alter table teacher_staff.hr_applications add column if not exists payment_state text not null default 'none' check (payment_state in ('none', 'due', 'paid'));

create table if not exists teacher_staff.hr_payments (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references teacher_staff.hr_applications(id) on delete cascade,
  circular_id    uuid not null,
  phone          text not null,
  tran_id        text not null unique,
  amount         numeric(10,2) not null check (amount > 0),
  currency       text not null default 'BDT',
  mode           text not null default 'sandbox',
  status         text not null default 'created' check (status in ('created', 'pending', 'paid', 'failed', 'cancelled', 'expired', 'refunded', 'duplicate')),
  session_key    text,
  val_id         text unique,
  bank_tran_id   text,
  card_type      text,
  card_brand     text,
  risk_level     text,
  source         text,
  raw            jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  paid_at        timestamptz,
  last_checked_at timestamptz,
  refunded_at    timestamptz,
  refund_ref     text
);
create index if not exists hr_payments_app    on teacher_staff.hr_payments (application_id, created_at desc);
create index if not exists hr_payments_status on teacher_staff.hr_payments (status, created_at);

create table if not exists teacher_staff.hr_payment_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  tran_id text not null default '',
  kind    text not null default '',
  ip      text not null default '',
  payload jsonb not null default '{}'::jsonb,
  note    text not null default ''
);
create index if not exists hr_payment_log_tran on teacher_staff.hr_payment_log (tran_id, at desc);

alter table teacher_staff.hr_payments    enable row level security;
alter table teacher_staff.hr_payment_log enable row level security;
revoke all on teacher_staff.hr_payments, teacher_staff.hr_payment_log from anon, authenticated;
grant select, insert, update, delete on teacher_staff.hr_payments, teacher_staff.hr_payment_log to service_role;
grant usage, select on sequence teacher_staff.hr_payment_log_id_seq to service_role;

notify pgrst, 'reload schema';
