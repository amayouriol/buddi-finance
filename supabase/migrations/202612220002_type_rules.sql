-- What the owner says a name or a category is: "refugio" is a bar.
-- Everything not listed here is recognised by the rules in icons.js (EXPENSE_TYPES).
-- type is a key common to every user; the icon and each person's own category come from it.
-- scope 'name' applies to every movement with that description; 'category' to a whole category.
-- match holds plain text: lower case, without accents or punctuation.
create table if not exists public.type_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  scope text not null check (scope in ('name', 'category')),
  match text not null check (length(trim(match)) between 1 and 200),
  type text not null check (type ~ '^[a-z_]{1,40}$'),
  created_at timestamptz not null default now(),
  unique (owner_id, scope, match)
);

alter table public.type_rules enable row level security;
revoke all on table public.type_rules from anon, authenticated;
grant select, insert, update, delete on table public.type_rules to authenticated;

drop policy if exists type_rules_owner on public.type_rules;
create policy type_rules_owner on public.type_rules
  for all to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
notify pgrst, 'reload schema';
