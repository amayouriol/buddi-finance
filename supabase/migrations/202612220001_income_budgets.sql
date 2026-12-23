-- Budgets cover spending and income, for any category the owner uses.
-- monthly_limit stays the monthly base amount: a limit for spending, a target for income.
-- month_amounts replaces the base in some calendar months, e.g. {"1": 900, "9": 900}
-- for a payment due every January and September. The base may be 0 when only those months count.
-- Existing budgets keep their amounts and become spending budgets.
alter table public.budgets add column if not exists kind text not null default 'expense';
alter table public.budgets add column if not exists month_amounts jsonb not null default '{}'::jsonb;

create or replace function public.valid_budget_months(amounts jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(amounts) <> 'object' then false else not exists (
    select 1 from jsonb_each(amounts) as item(key, value)
    where item.key !~ '^([1-9]|1[0-2])$'
      or case when jsonb_typeof(item.value) = 'number' then (item.value #>> '{}')::numeric < 0 else true end
  ) end
$$;

alter table public.budgets drop constraint if exists budgets_kind_check;
alter table public.budgets add constraint budgets_kind_check check (kind in ('expense', 'income'));
alter table public.budgets drop constraint if exists budgets_category_check;
alter table public.budgets add constraint budgets_category_check check (length(trim(category)) between 1 and 60);
alter table public.budgets drop constraint if exists budgets_month_amounts_check;
alter table public.budgets add constraint budgets_month_amounts_check check (public.valid_budget_months(month_amounts));
alter table public.budgets drop constraint if exists budgets_monthly_limit_check;
alter table public.budgets add constraint budgets_monthly_limit_check
  check (monthly_limit > 0 or (monthly_limit = 0 and month_amounts <> '{}'::jsonb));
alter table public.budgets drop constraint if exists budgets_owner_id_category_currency_key;
create unique index if not exists budgets_owner_kind_category_currency_unique
  on public.budgets (owner_id, kind, category, currency);
notify pgrst, 'reload schema';
