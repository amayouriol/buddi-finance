alter table public.transactions drop constraint if exists transactions_trip_kind_check;
alter table public.transactions add constraint transactions_trip_kind_check
  check (trip_kind is null or length(trim(trip_kind)) between 1 and 40);
notify pgrst, 'reload schema';
