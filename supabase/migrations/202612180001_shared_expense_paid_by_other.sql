-- A shared expense paid by another person may belong entirely to the owner
-- (for example, a friend pays for the owner's dinner). It then has a single
-- owner split equal to the bill: it counts in the owner's spending and
-- category, moves no personal account, and the owner owes the payer the
-- full amount. When the owner paid, at least one other participant is still
-- required, because otherwise it is a personal expense.
create or replace function public.validate_shared_expense_splits()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  target_transaction_id uuid;
  transaction_type text;
  transaction_status text;
  transaction_amount numeric(18, 2);
  transaction_payer uuid;
  share_total numeric(18, 2);
  owner_share_count integer;
  share_count integer;
begin
  if tg_table_name = 'transactions' then
    target_transaction_id := new.id;
  elsif tg_op = 'DELETE' then
    target_transaction_id := old.transaction_id;
  else
    target_transaction_id := new.transaction_id;
  end if;

  select t.type, t.status, t.amount, t.payer_member_id
    into transaction_type, transaction_status, transaction_amount, transaction_payer
    from public.transactions as t
    where t.id = target_transaction_id;

  if not found then
    return null;
  end if;

  if transaction_type <> 'shared_expense' then
    if exists (
      select 1 from public.transaction_splits as s
      where s.transaction_id = target_transaction_id
    ) then
      raise exception 'Only shared expenses can have participant splits';
    end if;
    return null;
  end if;

  if transaction_status = 'draft' then
    return null;
  end if;

  select count(*), count(*) filter (where s.is_owner), coalesce(sum(s.share_amount), 0)
    into share_count, owner_share_count, share_total
    from public.transaction_splits as s
    where s.transaction_id = target_transaction_id;

  if owner_share_count <> 1
    or share_total <> transaction_amount
    or (share_count < 2 and transaction_payer is null) then
    raise exception 'A posted shared expense needs one owner share and participant shares that sum to the bill total';
  end if;

  return null;
end;
$$;
