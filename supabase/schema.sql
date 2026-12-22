-- MONO FINANCE — Supabase schema
-- Run this in Supabase SQL Editor. One owner snapshot per Auth user.

create table if not exists public.finance_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  budget_month date not null,
  monthly_budget numeric(14,2) not null default 0,
  warning_threshold numeric(5,4) not null default 0.8,
  category_budgets jsonb not null default '[]'::jsonb,
  transactions jsonb not null default '[]'::jsonb,
  food_items jsonb not null default '[]'::jsonb,
  source_updated_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint warning_threshold_range check (warning_threshold >= 0 and warning_threshold <= 1)
);

alter table public.finance_snapshots enable row level security;

-- No anonymous access. Authenticated user can read only their own row.
revoke all on table public.finance_snapshots from anon;
grant select on table public.finance_snapshots to authenticated;

drop policy if exists "Owner reads own finance snapshot" on public.finance_snapshots;
create policy "Owner reads own finance snapshot"
on public.finance_snapshots
for select
to authenticated
using (auth.uid() = user_id);

-- Browser has no INSERT/UPDATE/DELETE grants. Only Edge Function service role writes.
-- Add table to Realtime publication (run once; if already present, ignore duplicate error).
alter publication supabase_realtime add table public.finance_snapshots;
