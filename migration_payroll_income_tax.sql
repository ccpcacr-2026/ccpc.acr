-- Bangladesh salary income-tax (AIT) withholding, merged into the Payroll
-- engine from the installed "bd-payroll"/"bangladesh-pit" Claude Skills
-- (.agents/skills/bd-payroll) — Income Tax Act 2023 section 86 average-rate
-- method on an annual estimate, AY 2026-2027 bands/exclusion/rebate from the
-- Finance Act. Opt-in and off by default (is_enabled=false, and a person is
-- only taxed once an admin creates a profile row for them) so existing
-- payroll runs are completely unaffected until an admin turns this on.

-- One global settings row (id is always 1) — every rate/band/threshold is a
-- plain editable column, not a hardcoded constant, since NBR changes these
-- figures most years and an admin should never need a code deploy to update
-- them. Seeded with the skill's AY 2026-2027 figures.
create table if not exists payroll.income_tax_settings (
  id int primary key default 1,
  is_enabled boolean not null default false,
  tax_year_label text not null default '2026-2027',
  threshold_general numeric not null default 400000,
  threshold_women_senior numeric not null default 450000,
  threshold_disability_third_gender numeric not null default 525000,
  threshold_freedom_fighter numeric not null default 550000,
  dependent_disability_addon numeric not null default 50000,
  band1_width numeric not null default 300000,
  band1_rate numeric not null default 0.10,
  band2_width numeric not null default 400000,
  band2_rate numeric not null default 0.15,
  band3_width numeric not null default 500000,
  band3_rate numeric not null default 0.20,
  band4_width numeric not null default 2000000,
  band4_rate numeric not null default 0.25,
  band5_rate numeric not null default 0.30,
  minimum_tax numeric not null default 5000,
  minimum_tax_new_taxpayer numeric not null default 1000,
  employment_exclusion_fraction numeric not null default 0.3333333333,
  employment_exclusion_cap numeric not null default 500000,
  rebate_income_percent numeric not null default 0.03,
  rebate_investment_percent numeric not null default 0.10,
  rebate_cap numeric not null default 750000,
  updated_by text,
  updated_at timestamptz not null default now(),
  check (id = 1)
);
insert into payroll.income_tax_settings (id) values (1) on conflict (id) do nothing;
grant all on payroll.income_tax_settings to service_role;

-- Per-person relief inputs. No row here = not taxed at all, regardless of
-- is_enabled above — an admin opts each employee in explicitly (matches the
-- skill's own point that a reduced/no-deduction certificate is a separate,
-- real mechanism, not something to infer).
create table if not exists payroll.income_tax_profiles (
  user_id text primary key,
  category text not null default 'general'
    check (category in ('general', 'women_senior', 'disability_third_gender', 'freedom_fighter')),
  dependents_with_disability int not null default 0,
  eligible_investment_annual numeric not null default 0,
  estimated_annual_bonus numeric not null default 0,
  other_annual_income numeric not null default 0,
  is_new_taxpayer boolean not null default false,
  is_enabled boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant all on payroll.income_tax_profiles to service_role;

-- Cumulative amount actually withheld so far THIS fiscal year (July-June),
-- per person — the "already_deducted" input the skill's own in-year
-- correction method needs. Only ever touched at approve_run/
-- revert_run_to_draft (mirrors how section_entries.remaining_amount is kept
-- in sync there), never inside the draft-recompute path, so re-running a
-- draft never double-counts.
create table if not exists payroll.income_tax_ytd (
  user_id text not null,
  fiscal_year text not null,
  withheld_amount numeric not null default 0,
  primary key (user_id, fiscal_year)
);
grant all on payroll.income_tax_ytd to service_role;

notify pgrst, 'reload schema';
