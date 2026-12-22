-- People the owner shares money with outside any group.
-- Each owner has at most one hidden "direct" group that holds those people, so shared
-- expenses, loans and payments keep the same accounting rules without a named group.
alter table public.groups add column if not exists is_direct boolean not null default false;
create unique index if not exists groups_owner_direct_unique on public.groups (owner_id) where is_direct;
