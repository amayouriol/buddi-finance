-- Align historical import types with Buddi's personal and shared ledgers.
alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check
  check (type in (
    'personal_expense', 'income', 'balance_adjustment', 'transfer',
    'shared_expense', 'settlement_received', 'settlement_paid',
    'shared_receivable', 'shared_balance_adjustment', 'expense_refund'
  ));

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname
    from pg_constraint
    where conrelid = 'public.transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%type = ''personal_expense''%'
      and pg_get_constraintdef(oid) like '%payer_member_id%'
  loop
    execute format('alter table public.transactions drop constraint %I', constraint_row.conname);
  end loop;
end;
$$;

alter table public.transactions add constraint transactions_import_type_shape_check check (
  (type = 'personal_expense' and account_id is not null and category is not null and group_id is null and source_account_id is null and destination_account_id is null and payer_member_id is null and counterparty_member_id is null and adjustment_direction is null)
  or (type = 'income' and account_id is not null and group_id is null and source_account_id is null and destination_account_id is null and payer_member_id is null and counterparty_member_id is null and adjustment_direction is null)
  or (type = 'balance_adjustment' and account_id is not null and category is not null and group_id is null and source_account_id is null and destination_account_id is null and payer_member_id is null and counterparty_member_id is null and adjustment_direction is not null)
  or (type = 'transfer' and account_id is null and group_id is null and source_account_id is not null and destination_account_id is not null and source_account_id <> destination_account_id and payer_member_id is null and counterparty_member_id is null and adjustment_direction is null and ((destination_amount is null and destination_currency is null) or (destination_amount is not null and destination_currency is not null)) and (destination_currency is distinct from currency or destination_amount is null or destination_amount = amount))
  or (type = 'shared_expense' and group_id is not null and category is not null and source_account_id is null and destination_account_id is null and counterparty_member_id is null and adjustment_direction is null and ((payer_member_id is null and account_id is not null) or (payer_member_id is not null and account_id is null)))
  or (type in ('settlement_received', 'settlement_paid') and group_id is not null and counterparty_member_id is not null and account_id is not null and source_account_id is null and destination_account_id is null and payer_member_id is null and adjustment_direction is null)
  or (type = 'shared_receivable' and group_id is not null and counterparty_member_id is not null and account_id is not null and source_account_id is null and destination_account_id is null and payer_member_id is null and adjustment_direction is null)
  or (type = 'shared_balance_adjustment' and account_id is null and group_id is null and source_account_id is null and destination_account_id is null and payer_member_id is null and counterparty_member_id is null and adjustment_direction is not null)
  or (type = 'expense_refund' and account_id is not null and group_id is null and source_account_id is null and destination_account_id is null and payer_member_id is null and counterparty_member_id is null and adjustment_direction is null)
);

-- An imported shared-expense draft becomes posted only after its owner share
-- and participant allocations have been supplied atomically.
create or replace function public.update_shared_expense(
  p_transaction_id uuid,
  p_description text,
  p_occurred_at timestamptz,
  p_amount numeric,
  p_category text,
  p_account_id uuid,
  p_payer_member_id uuid,
  p_owner_share numeric,
  p_participant_splits jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  target_owner_id uuid := auth.uid();
  target_group_id uuid;
  target_currency text;
  participant_count integer;
  participant_total numeric(18, 2);
  unique_participant_count integer;
begin
  if target_owner_id is null then raise exception 'Sign in before editing a shared expense'; end if;
  if length(trim(coalesce(p_description, ''))) = 0 or length(trim(coalesce(p_category, ''))) = 0 or p_occurred_at is null or p_amount is null or p_amount <= 0 or p_owner_share is null or p_owner_share <= 0 or p_owner_share >= p_amount or jsonb_typeof(p_participant_splits) is distinct from 'array' then
    raise exception 'Enter a description, date, category, bill total, owner share, and participant splits';
  end if;
  select t.group_id, t.currency into target_group_id, target_currency
  from public.transactions as t
  where t.id = p_transaction_id and t.owner_id = target_owner_id and t.type = 'shared_expense'
    and (t.status = 'posted' or (t.status = 'draft' and t.capture_source = 'import'))
  for update;
  if not found then raise exception 'This shared expense is unavailable or cannot be edited'; end if;
  if (p_payer_member_id is null and p_account_id is null) or (p_payer_member_id is not null and p_account_id is not null) then
    raise exception 'Choose your account when you paid, or a group member when someone else paid';
  end if;
  if p_payer_member_id is not null and not exists (select 1 from public.group_members m where m.id = p_payer_member_id and m.group_id = target_group_id and m.owner_id = target_owner_id) then
    raise exception 'The payer must belong to this group';
  end if;
  if p_account_id is not null and not exists (select 1 from public.accounts a where a.id = p_account_id and a.owner_id = target_owner_id and a.currency = target_currency) then
    raise exception 'Choose an account in the shared expense currency';
  end if;
  select count(*), count(distinct s.group_member_id), coalesce(sum(s.share_amount), 0)
    into participant_count, unique_participant_count, participant_total
  from jsonb_to_recordset(p_participant_splits) as s(group_member_id uuid, share_amount numeric)
  join public.group_members m on m.id = s.group_member_id and m.group_id = target_group_id and m.owner_id = target_owner_id
  where s.share_amount > 0;
  if participant_count = 0 or participant_count <> jsonb_array_length(p_participant_splits) or participant_count <> unique_participant_count or p_owner_share + participant_total <> p_amount then
    raise exception 'Participant shares must be positive, unique, in this group, and sum with your share to the bill total';
  end if;
  update public.transactions set description = trim(p_description), occurred_at = p_occurred_at, amount = p_amount,
    category = trim(p_category), account_id = p_account_id, payer_member_id = p_payer_member_id,
    status = 'posted', confirmed_at = now(), updated_at = now()
  where id = p_transaction_id and owner_id = target_owner_id;
  delete from public.transaction_splits where transaction_id = p_transaction_id and owner_id = target_owner_id;
  insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount)
  values (p_transaction_id, target_owner_id, target_group_id, null, true, p_owner_share);
  insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount)
  select p_transaction_id, target_owner_id, target_group_id, s.group_member_id, false, s.share_amount
  from jsonb_to_recordset(p_participant_splits) as s(group_member_id uuid, share_amount numeric);
end;
$$;
