alter table public.trips add column if not exists is_guess boolean not null default false;
alter table public.transactions add column if not exists trip_guess boolean not null default false;
notify pgrst, 'reload schema';
