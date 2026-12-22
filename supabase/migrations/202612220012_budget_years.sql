-- A budget can start in a given year, so next year can be planned without changing this one.
-- from_year 0 is the budget people already have: it counts for every year until a later one takes over.
-- A year uses the rows with the latest from_year that is not after it. Existing rows keep their amounts.
alter table public.budgets add column if not exists from_year smallint not null default 0;
alter table public.budgets drop constraint if exists budgets_from_year_check;
alter table public.budgets add constraint budgets_from_year_check check (from_year = 0 or from_year between 2000 and 2200);
create unique index if not exists budgets_owner_year_kind_category_currency_unique
  on public.budgets (owner_id, from_year, kind, category, currency);
drop index if exists public.budgets_owner_kind_category_currency_unique;
notify pgrst, 'reload schema';
