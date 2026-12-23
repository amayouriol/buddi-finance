-- What was said at the table about a bill, kept until its photo arrives. It is only text for its owner:
-- it is not a transaction, so it moves no balance and reaches nobody.
create table if not exists public.bill_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '' check (length(title) <= 120),
  words text not null check (length(trim(words)) > 0 and length(words) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bill_drafts_owner_idx on public.bill_drafts (owner_id, created_at desc);
alter table public.bill_drafts enable row level security;
revoke all on table public.bill_drafts from public, anon, authenticated;
grant select, delete on table public.bill_drafts to authenticated;
grant insert (title, words), update (title, words, updated_at) on table public.bill_drafts to authenticated;
drop policy if exists bill_drafts_owner on public.bill_drafts;
create policy bill_drafts_owner on public.bill_drafts for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
notify pgrst, 'reload schema';
