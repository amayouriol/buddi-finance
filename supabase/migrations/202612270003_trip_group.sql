alter table public.trips add column if not exists group_id uuid;
alter table public.trips drop constraint if exists trips_group_fk;
alter table public.trips add constraint trips_group_fk
  foreign key (group_id, owner_id) references public.groups (id, owner_id) on delete set null (group_id);
notify pgrst, 'reload schema';
