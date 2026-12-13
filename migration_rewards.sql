-- Rewards Shop: students spend "Gyanix" on rewards the school sets up.
--   student.reward_settings  one row: shop on/off, and the date Gyanix counting starts from
--   student.reward_items     the catalogue (digital extras, class privileges, real items later)
--   student.reward_orders    one row per purchase; this is also the spending ledger
--   student.reward_equipped  the title and frame a student has switched on
--
-- Gyanix is NOT a second ledger: balance = XP earned (student.xp_entries, never below 0,
-- counted from reward_settings.earn_from) minus the price of orders that are pending or done.
-- Spending never changes XP, so a student's level, rank and badges stay as they are.
-- A rejected or cancelled order stops counting, which is the refund.
--
-- student.shop_redeem() buys; student.shop_settle() fulfils, rejects or cancels. Both take a lock per
-- student, so two quick taps can never spend the same Gyanix twice or sell the last item twice.
-- Used by ccpc-teachers (/api/rewards-admin) and ccpc-students (/api/shop).
-- Additive and idempotent: safe to run more than once. Access: service_role only.

create table if not exists student.reward_settings (
  id         boolean primary key default true check (id),
  shop_open  boolean     not null default true,
  earn_from  timestamptz,                       -- null = all XP ever earned counts as Gyanix
  updated_by text,
  updated_at timestamptz not null default now()
);
-- The shop starts closed: the school sets the rewards and amounts, then opens it (Rewards > Settings).
insert into student.reward_settings (id, shop_open) values (true, false) on conflict do nothing;

create table if not exists student.reward_items (
  id              bigserial primary key,
  title           text        not null check (length(btrim(title)) between 2 and 80),
  description     text        not null default '',
  icon            text        not null default '🎁',
  kind            text        not null check (kind in ('digital', 'privilege', 'item')),
  effect          jsonb       not null default '{}'::jsonb,   -- digital: {"title":"Quiz Wizard"} or {"frame":"gold"}
  price           int         not null check (price between 1 and 1000000),
  stock           int         check (stock is null or stock >= 0),           -- null = no limit
  per_student     int         check (per_student is null or per_student between 1 and 1000),
  per_period      text        not null default 'forever' check (per_period in ('forever', 'month', 'week')),
  needs_approval  boolean     not null default true,
  classes         jsonb       not null default '[]'::jsonb,   -- [] = every class, else ["Six","Seven"]
  active          boolean     not null default true,
  opens_at        timestamptz,
  closes_at       timestamptz,
  sort            int         not null default 100,
  created_by      text        not null default '',
  created_by_name text        not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists student.reward_orders (
  id              bigserial primary key,
  item_id         bigint      not null references student.reward_items(id) on delete restrict,
  student_id      text        not null,
  student_name    text        not null default '',
  class           text        not null default '',
  section         text        not null default '',
  roll            text        not null default '',
  item_title      text        not null,                       -- what it was called when bought
  item_icon       text        not null default '🎁',
  item_kind       text        not null,
  effect          jsonb       not null default '{}'::jsonb,
  price           int         not null,
  status          text        not null default 'pending' check (status in ('pending', 'fulfilled', 'rejected', 'cancelled')),
  code            text        not null default '',            -- shown to the student to collect a pending reward
  staff_note      text        not null default '',
  decided_by      text        not null default '',
  decided_by_name text        not null default '',
  decided_at      timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists reward_orders_student_idx on student.reward_orders (student_id, created_at desc);
create index if not exists reward_orders_status_idx  on student.reward_orders (status, created_at desc);
create index if not exists reward_orders_item_idx    on student.reward_orders (item_id);

create table if not exists student.reward_equipped (
  student_id text primary key,
  title      text,
  frame      text,
  updated_at timestamptz not null default now()
);

-- ── Balance ───────────────────────────────────────────────────────────────────
create or replace function student.gyanix(p_student text) returns jsonb
language sql stable set search_path = '' as $$
  with e as (
    select greatest(coalesce(sum(x.xp), 0), 0)::bigint as earned
    from student.xp_entries x
    where x.student_id = p_student
      and x.at >= coalesce((select earn_from from student.reward_settings where id), '-infinity'::timestamptz)
  ), s as (
    select coalesce(sum(price), 0)::bigint as spent
    from student.reward_orders where student_id = p_student and status in ('pending', 'fulfilled')
  )
  select jsonb_build_object('earned', e.earned, 'spent', s.spent, 'balance', greatest(e.earned - s.spent, 0))
  from e, s;
$$;

-- ── Buy ───────────────────────────────────────────────────────────────────────
create or replace function student.shop_redeem(p_student text, p_item bigint) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_open   boolean;
  v_me     student.students_data%rowtype;
  v_item   student.reward_items%rowtype;
  v_since  timestamptz;
  v_have   int;
  v_bal    jsonb;
  v_status text;
  v_code   text := '';
  v_id     bigint;
begin
  perform pg_advisory_xact_lock(hashtext('gyanix:' || p_student));

  select shop_open into v_open from student.reward_settings where id;
  if not coalesce(v_open, true) then
    return jsonb_build_object('ok', false, 'message', 'The shop is closed for now.');
  end if;

  select * into v_me from student.students_data where student_id = p_student limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Please sign in again.', 'code', 'reauth');
  end if;

  select * into v_item from student.reward_items where id = p_item for update;
  if not found or not v_item.active then
    return jsonb_build_object('ok', false, 'message', 'This reward is not available.');
  end if;
  if (v_item.opens_at is not null and v_item.opens_at > now()) or (v_item.closes_at is not null and v_item.closes_at <= now()) then
    return jsonb_build_object('ok', false, 'message', 'This reward is not open right now.');
  end if;
  if jsonb_array_length(v_item.classes) > 0 and not (v_item.classes ? coalesce(v_me.class, '')) then
    return jsonb_build_object('ok', false, 'message', 'This reward is not for your class.');
  end if;
  if v_item.stock is not null and v_item.stock <= 0 then
    return jsonb_build_object('ok', false, 'message', 'Sorry, this reward is sold out.');
  end if;

  if v_item.per_student is not null then
    v_since := case v_item.per_period
      when 'month' then date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
      when 'week'  then date_trunc('week',  now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
      else '-infinity'::timestamptz end;
    select count(*) into v_have from student.reward_orders
    where student_id = p_student and item_id = p_item and status in ('pending', 'fulfilled') and created_at >= v_since;
    if v_have >= v_item.per_student then
      return jsonb_build_object('ok', false, 'message', case v_item.per_period
        when 'forever' then 'You already have this reward.'
        else 'You have reached the limit for this reward this ' || v_item.per_period || '.' end);
    end if;
  end if;

  v_bal := student.gyanix(p_student);
  if (v_bal ->> 'balance')::bigint < v_item.price then
    return jsonb_build_object('ok', false, 'message',
      'You need ' || (v_item.price - (v_bal ->> 'balance')::bigint) || ' more Gyanix.', 'balance', (v_bal ->> 'balance')::bigint);
  end if;

  v_status := case when v_item.needs_approval then 'pending' else 'fulfilled' end;
  if v_status = 'pending' then
    v_code := upper(substr(md5(random()::text || clock_timestamp()::text || p_student), 1, 6));
  end if;

  insert into student.reward_orders
    (item_id, student_id, student_name, class, section, roll, item_title, item_icon, item_kind, effect, price, status, code, decided_at)
  values
    (v_item.id, p_student, coalesce(v_me.student_name, ''), coalesce(v_me.class, ''), coalesce(v_me.section, ''), coalesce(v_me.roll, ''),
     v_item.title, v_item.icon, v_item.kind, v_item.effect, v_item.price, v_status, v_code,
     case when v_status = 'fulfilled' then now() end)
  returning id into v_id;

  if v_item.stock is not null then
    update student.reward_items set stock = stock - 1, updated_at = now() where id = v_item.id;
  end if;

  -- a first title or frame is switched on straight away
  if v_status = 'fulfilled' and v_item.kind = 'digital' then
    if v_item.effect ? 'title' then
      insert into student.reward_equipped (student_id, title) values (p_student, v_item.effect ->> 'title')
      on conflict (student_id) do update set title = coalesce(student.reward_equipped.title, excluded.title), updated_at = now();
    end if;
    if v_item.effect ? 'frame' then
      insert into student.reward_equipped (student_id, frame) values (p_student, v_item.effect ->> 'frame')
      on conflict (student_id) do update set frame = coalesce(student.reward_equipped.frame, excluded.frame), updated_at = now();
    end if;
  end if;

  v_bal := student.gyanix(p_student);
  return jsonb_build_object('ok', true, 'order_id', v_id, 'status', v_status, 'code', v_code,
    'balance', (v_bal ->> 'balance')::bigint);
end $$;

-- ── Fulfil, reject or cancel a waiting order ──────────────────────────────────
-- p_to: 'fulfilled' or 'rejected' (staff), 'cancelled' (the student, with p_student set).
-- Rejecting or cancelling gives the Gyanix back (it stops counting as spent) and returns the stock.
create or replace function student.shop_settle(p_order bigint, p_to text, p_by text, p_by_name text, p_note text, p_student text default null)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_order student.reward_orders%rowtype;
begin
  if p_to not in ('fulfilled', 'rejected', 'cancelled') then
    return jsonb_build_object('ok', false, 'message', 'Unknown change.');
  end if;
  select * into v_order from student.reward_orders where id = p_order for update;
  if not found or (p_student is not null and v_order.student_id <> p_student) then
    return jsonb_build_object('ok', false, 'message', 'Order not found.');
  end if;
  perform pg_advisory_xact_lock(hashtext('gyanix:' || v_order.student_id));
  if p_student is not null and p_to <> 'cancelled' then
    return jsonb_build_object('ok', false, 'message', 'Only the school can do that.');
  end if;
  if v_order.status <> 'pending' then
    return jsonb_build_object('ok', false, 'message', case v_order.status
      when 'fulfilled' then 'This reward has already been given.'
      else 'This order is already closed.' end);
  end if;

  update student.reward_orders
     set status = p_to, staff_note = left(coalesce(p_note, ''), 300), decided_by = coalesce(p_by, ''),
         decided_by_name = coalesce(p_by_name, ''), decided_at = now()
   where id = p_order;

  if p_to in ('rejected', 'cancelled') then
    update student.reward_items set stock = stock + 1, updated_at = now() where id = v_order.item_id and stock is not null;
  end if;
  return jsonb_build_object('ok', true, 'status', p_to);
end $$;

-- ── A few examples, switched off, so the Rewards page is not empty ───────────
insert into student.reward_items (title, description, icon, kind, effect, price, stock, per_student, per_period, needs_approval, active, sort, created_by_name)
select * from (values
  ('Gold avatar frame',        'A gold ring around your picture in the Arena.',                       '🥇', 'digital',   '{"frame":"gold"}'::jsonb,           250, null::int, 1,    'forever', false, false, 10, 'Example'),
  ('Title: Quiz Wizard',       'Shows "Quiz Wizard" under your name in the Arena.',                    '🧙', 'digital',   '{"title":"Quiz Wizard"}'::jsonb,    150, null::int, 1,    'forever', false, false, 11, 'Example'),
  ('Choose your seat',         'Sit anywhere you like for one week. Your class teacher gives it.',    '💺', 'privilege', '{}'::jsonb,                         300, null::int, 1,    'month',   true,  false, 20, 'Example'),
  ('Teacher for 10 minutes',   'Lead the start of a lesson. Agree a time with your class teacher.',   '🧑‍🏫', 'privilege', '{}'::jsonb,                         400, null::int, 1,    'month',   true,  false, 21, 'Example')
) as v(title, description, icon, kind, effect, price, stock, per_student, per_period, needs_approval, active, sort, created_by_name)
where not exists (select 1 from student.reward_items);

-- ── Access ───────────────────────────────────────────────────────────────────
alter table student.reward_settings enable row level security;
alter table student.reward_items    enable row level security;
alter table student.reward_orders   enable row level security;
alter table student.reward_equipped enable row level security;
revoke all on student.reward_settings, student.reward_items, student.reward_orders, student.reward_equipped from public, anon, authenticated;
grant  all on student.reward_settings, student.reward_items, student.reward_orders, student.reward_equipped to service_role;
revoke all on function student.gyanix(text), student.shop_redeem(text, bigint), student.shop_settle(bigint, text, text, text, text, text) from public, anon, authenticated;
grant  execute on function student.gyanix(text), student.shop_redeem(text, bigint), student.shop_settle(bigint, text, text, text, text, text) to service_role;
grant  usage, select on all sequences in schema student to service_role;

notify pgrst, 'reload schema';
