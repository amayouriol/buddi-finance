-- Trips: a name, optional dates and an optional budget, plus two optional labels on a transaction.
-- trip_id says which trip an expense belongs to; trip_kind says what it was for
-- (flight, hotel, food, transport, souvenir, activities).
-- Nothing here changes how balances, shares or budgets are calculated, and no existing row is modified.
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  start_date date,
  end_date date,
  budget numeric(18, 2) check (budget is null or budget >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  check (start_date is null or end_date is null or end_date >= start_date),
  unique (id, owner_id)
);

alter table public.trips enable row level security;
revoke all on table public.trips from anon, authenticated;
grant select, insert, update, delete on table public.trips to authenticated;

drop policy if exists trips_owner on public.trips;
create policy trips_owner on public.trips
  for all to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

alter table public.transactions add column if not exists trip_id uuid;
alter table public.transactions add column if not exists trip_kind text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_trip_kind_check') then
    alter table public.transactions add constraint transactions_trip_kind_check
      check (trip_kind is null or trip_kind in ('flight', 'hotel', 'food', 'transport', 'souvenir', 'activities'));
  end if;
  -- Deleting a trip only clears the label. The expenses stay.
  if not exists (select 1 from pg_constraint where conname = 'transactions_trip_fk') then
    alter table public.transactions add constraint transactions_trip_fk
      foreign key (trip_id, owner_id) references public.trips (id, owner_id) on delete set null (trip_id);
  end if;
end $$;

create index if not exists transactions_trip_idx on public.transactions (trip_id) where trip_id is not null;
notify pgrst, 'reload schema';
