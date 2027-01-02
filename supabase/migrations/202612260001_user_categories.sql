-- The owner's own category list, for spending and for income.
-- The app fills it with the usual categories the first time and the owner can then add, rename or remove them.
-- Records keep the category as text, so nothing here changes an existing transaction by itself.
create table if not exists public.user_categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('expense', 'income')),
  name text not null check (length(trim(name)) between 1 and 60),
  color text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists user_categories_owner_kind_name_unique
  on public.user_categories (owner_id, kind, lower(trim(name)));

alter table public.user_categories enable row level security;
revoke all on table public.user_categories from anon, authenticated;
grant select, insert, update, delete on table public.user_categories to authenticated;
drop policy if exists user_categories_owner on public.user_categories;
create policy user_categories_owner on public.user_categories
  for all to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Renaming moves every record, budget and rule that used the old name, all or nothing.
create or replace function public.rename_category(p_kind text, p_old text, p_new text)
returns void language plpgsql security invoker set search_path = public as $$
declare
  v_new text := trim(p_new);
begin
  if p_kind not in ('expense', 'income') then raise exception 'Unknown kind'; end if;
  if length(v_new) not between 1 and 60 then raise exception 'The name must have 1 to 60 characters'; end if;
  if lower(v_new) <> lower(trim(p_old)) and exists (
    select 1 from user_categories where owner_id = auth.uid() and kind = p_kind and lower(trim(name)) = lower(v_new)
  ) then raise exception 'There is already a category called %', v_new; end if;
  update user_categories set name = v_new where owner_id = auth.uid() and kind = p_kind and name = p_old;
  update transactions set category = v_new, updated_at = now()
    where owner_id = auth.uid() and category = p_old and ((p_kind = 'income') = (type = 'income'));
  update budgets set category = v_new where owner_id = auth.uid() and kind = p_kind and category = p_old;
  update type_rules set category = v_new where owner_id = auth.uid() and category = p_old;
end $$;

-- Removing a category in use needs another one to take its records.
create or replace function public.delete_category(p_kind text, p_name text, p_move_to text default null)
returns void language plpgsql security invoker set search_path = public as $$
declare
  v_in_use boolean;
begin
  if p_kind not in ('expense', 'income') then raise exception 'Unknown kind'; end if;
  select exists (select 1 from transactions where owner_id = auth.uid() and category = p_name and ((p_kind = 'income') = (type = 'income')))
      or exists (select 1 from budgets where owner_id = auth.uid() and kind = p_kind and category = p_name)
      or exists (select 1 from type_rules where owner_id = auth.uid() and category = p_name)
    into v_in_use;
  if v_in_use then
    if p_move_to is null or trim(p_move_to) = '' or lower(trim(p_move_to)) = lower(trim(p_name)) then
      raise exception 'Choose another category to take its records';
    end if;
    update transactions set category = trim(p_move_to), updated_at = now()
      where owner_id = auth.uid() and category = p_name and ((p_kind = 'income') = (type = 'income'));
    -- A budget that would collide with one already on the target keeps the target's.
    delete from budgets b where b.owner_id = auth.uid() and b.kind = p_kind and b.category = p_name
      and exists (select 1 from budgets t where t.owner_id = b.owner_id and t.kind = b.kind and t.category = trim(p_move_to)
        and t.from_year = b.from_year and t.currency = b.currency);
    update budgets set category = trim(p_move_to) where owner_id = auth.uid() and kind = p_kind and category = p_name;
    update type_rules set category = trim(p_move_to) where owner_id = auth.uid() and category = p_name;
  end if;
  delete from user_categories where owner_id = auth.uid() and kind = p_kind and name = p_name;
end $$;

revoke all on function public.rename_category(text, text, text) from public, anon;
revoke all on function public.delete_category(text, text, text) from public, anon;
grant execute on function public.rename_category(text, text, text) to authenticated;
grant execute on function public.delete_category(text, text, text) to authenticated;
notify pgrst, 'reload schema';
