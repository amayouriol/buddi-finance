-- Shared expenses that reach the other person.
-- A person in someone's ledger can be connected, once and with their consent, to a real Buddi account.
-- From then on their share of each new expense is copied into their own ledger. Nobody reads another
-- ledger: the copy is written by the functions below, and carries only what concerns the recipient.
create table if not exists public.connections (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references auth.users (id) on delete cascade,
  requester_name text not null check (length(trim(requester_name)) between 1 and 60),
  person text not null check (length(trim(person)) between 1 and 120), -- how the requester calls them
  recipient_email text not null check (length(recipient_email) between 3 and 254),
  recipient uuid references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'ended')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  check (status <> 'accepted' or (recipient is not null and accepted_at is not null)),
  check (recipient is distinct from requester)
);
create unique index if not exists connections_person_unique on public.connections (requester, lower(person)) where status in ('pending', 'accepted');
create unique index if not exists connections_email_unique on public.connections (requester, recipient_email) where status in ('pending', 'accepted');
create index if not exists connections_recipient_idx on public.connections (recipient);
create index if not exists connections_recipient_email_idx on public.connections (recipient_email) where status = 'pending';

create table if not exists public.shared_items (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.connections (id) on delete cascade,
  sender uuid not null references auth.users (id) on delete cascade,
  recipient uuid not null references auth.users (id) on delete cascade,
  source_transaction_id uuid not null, -- the sender's record
  transaction_id uuid,                 -- the recipient's copy, while it exists
  -- share: the recipient's part of a bill. paid: a bill the recipient paid. info: they paid but had no part.
  mode text not null check (mode in ('share', 'paid', 'info', 'settlement_paid', 'settlement_received')),
  -- waiting: the recipient must choose an account first. removed: they took it out of their ledger.
  status text not null check (status in ('posted', 'waiting', 'info', 'removed', 'dismissed', 'cancelled')),
  description text not null,
  occurred_at timestamptz not null,
  currency text not null check (currency in ('USD', 'PEN')),
  share numeric(18, 2) not null check (share > 0),
  others jsonb,                        -- only in mode paid: who else had a part, and how much
  category_ready boolean not null default false,
  report text check (report in ('not_mine', 'wrong')),
  report_note text check (report_note is null or length(report_note) <= 200),
  updated_at timestamptz not null default now(),
  unique (source_transaction_id, recipient)
);
create unique index if not exists shared_items_copy_unique on public.shared_items (transaction_id) where transaction_id is not null;
create index if not exists shared_items_recipient_idx on public.shared_items (recipient);
create index if not exists shared_items_sender_idx on public.shared_items (sender);

alter table public.connections enable row level security;
alter table public.shared_items enable row level security;
revoke all on table public.connections, public.shared_items from anon, authenticated;
-- Connections are read through my_connections(). Items are written only by the functions below.
grant select on table public.shared_items to authenticated;
drop policy if exists shared_items_select_party on public.shared_items;
create policy shared_items_select_party on public.shared_items
  for select to authenticated using (recipient = (select auth.uid()) or sender = (select auth.uid()));

/* ---------- Internal helpers: never callable from the app ---------- */
create or replace function public.shared_member(p_owner uuid, p_name text)
returns table (group_id uuid, member_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  direct_id uuid;
  found_id uuid;
begin
  select g.id into direct_id from public.groups g where g.owner_id = p_owner and g.is_direct;
  if direct_id is null then
    insert into public.groups (owner_id, name, is_direct)
    values (p_owner, case when exists (select 1 from public.groups g where g.owner_id = p_owner and lower(g.name) = 'individual') then 'Individual (people)' else 'Individual' end, true)
    returning id into direct_id;
  end if;
  select m.id into found_id from public.group_members m where m.group_id = direct_id and lower(m.display_name) = lower(trim(p_name));
  if found_id is null then
    insert into public.group_members (owner_id, group_id, display_name) values (p_owner, direct_id, trim(p_name)) returning id into found_id;
  end if;
  return query select direct_id, found_id;
end;
$$;

-- Takes the copy out of the recipient's ledger. The item forgets it first, so this is not read as the recipient's choice.
create or replace function public.drop_shared_copy(p_item uuid, p_status text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  copy_id uuid;
begin
  select i.transaction_id into copy_id from public.shared_items i where i.id = p_item for update;
  update public.shared_items set status = p_status, transaction_id = null, report = null, report_note = null, updated_at = now() where id = p_item;
  if copy_id is not null then delete from public.transactions t where t.id = copy_id; end if;
end;
$$;

create or replace function public.sync_shared_transaction(p_transaction uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.transactions%rowtype;
  c record;
  item public.shared_items%rowtype;
  person record;
  wanted_mode text;
  wanted_share numeric(18, 2);
  wanted_others jsonb;
  payer_name text;
  changed boolean;
begin
  select * into t from public.transactions where id = p_transaction;
  -- A copy is never shared again, and history files stay private.
  if t.id is not null and (exists (select 1 from public.shared_items i where i.transaction_id = t.id) or t.capture_source = 'import') then return; end if;

  for c in
    select k.* from public.connections k
    where k.status = 'accepted' and t.id is not null and k.requester = t.owner_id and t.created_at >= k.accepted_at
      and t.status = 'posted' and t.type in ('shared_expense', 'settlement_received', 'settlement_paid')
  loop
    wanted_mode := null; wanted_share := null; wanted_others := null;
    if t.type = 'shared_expense' then
      select sum(s.share_amount) into wanted_share
        from public.transaction_splits s join public.group_members m on m.id = s.group_member_id
        where s.transaction_id = t.id and m.linked_user_id = c.recipient;
      if exists (select 1 from public.group_members m where m.id = t.payer_member_id and m.linked_user_id = c.recipient) then
        if wanted_share is null then
          wanted_mode := 'info'; wanted_share := t.amount;
        else
          wanted_mode := 'paid';
          select jsonb_agg(jsonb_build_object('name', part.name, 'share', part.share)) into wanted_others from (
            select case when s.is_owner then c.requester_name else m.display_name end as name, sum(s.share_amount) as share
            from public.transaction_splits s left join public.group_members m on m.id = s.group_member_id
            where s.transaction_id = t.id and (s.is_owner or m.linked_user_id is distinct from c.recipient)
            group by 1) part;
        end if;
      elsif wanted_share is not null then
        wanted_mode := 'share';
      end if;
    elsif exists (select 1 from public.group_members m where m.id = t.counterparty_member_id and m.linked_user_id = c.recipient) then
      -- What the sender received is what the recipient paid, and the other way round.
      wanted_mode := case t.type when 'settlement_received' then 'settlement_paid' else 'settlement_received' end;
      wanted_share := t.amount;
    end if;

    select * into item from public.shared_items i where i.source_transaction_id = t.id and i.recipient = c.recipient for update;
    if wanted_mode is null then
      if item.id is not null and item.status <> 'cancelled' then perform public.drop_shared_copy(item.id, 'cancelled'); end if;
      continue;
    end if;

    changed := item.id is null or item.status = 'cancelled' or item.mode <> wanted_mode or item.share <> wanted_share
      or item.currency <> t.currency or item.others is distinct from wanted_others;
    -- What the person removed or set aside comes back only if their part changed.
    if not changed and item.status in ('removed', 'dismissed') then continue; end if;
    if item.id is null then
      insert into public.shared_items (connection_id, sender, recipient, source_transaction_id, mode, status, description, occurred_at, currency, share, others)
      values (c.id, t.owner_id, c.recipient, t.id, wanted_mode, case wanted_mode when 'share' then 'posted' when 'info' then 'info' else 'waiting' end, t.description, t.occurred_at, t.currency, wanted_share, wanted_others)
      returning * into item;
    else
      -- A copy that moved one of the recipient's accounts is confirmed again when its amounts change.
      if changed and item.transaction_id is not null and (item.mode <> 'share' or wanted_mode <> 'share') then
        perform public.drop_shared_copy(item.id, 'cancelled');
      end if;
      update public.shared_items i set connection_id = c.id, mode = wanted_mode, description = t.description, occurred_at = t.occurred_at, currency = t.currency,
          share = wanted_share, others = wanted_others, updated_at = now(),
          report = case when changed then null else i.report end, report_note = case when changed then null else i.report_note end,
          status = case when not changed then i.status when wanted_mode = 'share' then 'posted' when wanted_mode = 'info' then 'info' else 'waiting' end
        where i.id = item.id returning * into item;
    end if;

    if wanted_mode = 'share' then
      select m.display_name into payer_name from public.group_members m where m.id = t.payer_member_id;
      select * into person from public.shared_member(c.recipient, coalesce(payer_name, c.requester_name));
      if item.transaction_id is null then
        insert into public.transactions (owner_id, type, status, description, occurred_at, amount, currency, category, group_id, payer_member_id, capture_source, confirmed_at)
        values (c.recipient, 'shared_expense', 'posted', t.description, t.occurred_at, wanted_share, t.currency, t.category, person.group_id, person.member_id, 'manual', now())
        returning id into item.transaction_id;
        update public.shared_items set transaction_id = item.transaction_id, category_ready = false where id = item.id;
      else
        update public.transactions set description = t.description, occurred_at = t.occurred_at, amount = wanted_share, currency = t.currency,
          group_id = person.group_id, payer_member_id = person.member_id, updated_at = now() where id = item.transaction_id;
        delete from public.transaction_splits where transaction_id = item.transaction_id;
      end if;
      insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount)
      values (item.transaction_id, c.recipient, person.group_id, null, true, wanted_share);
    elsif item.status = 'posted' and item.transaction_id is not null then
      update public.transactions set occurred_at = t.occurred_at, updated_at = now(),
        description = case when wanted_mode = 'paid' then t.description else description end where id = item.transaction_id;
    end if;
  end loop;

  -- The record is gone, or it is no longer something to share.
  if t.id is null or t.status <> 'posted' or t.type not in ('shared_expense', 'settlement_received', 'settlement_paid') then
    for item in select i.* from public.shared_items i join public.connections k on k.id = i.connection_id
      where i.source_transaction_id = p_transaction and i.status <> 'cancelled' and k.status = 'accepted' loop
      perform public.drop_shared_copy(item.id, 'cancelled');
    end loop;
  end if;
end;
$$;

create or replace function public.share_transaction_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  item public.shared_items%rowtype;
begin
  if tg_op = 'DELETE' then
    select i.* into item from public.shared_items i where i.transaction_id = old.id;
    if item.id is not null then
      -- The recipient deleted their copy: it stays out, and the sender is told.
      update public.shared_items i set transaction_id = null, updated_at = now(),
        status = case when i.mode = 'share' then 'removed' else 'dismissed' end,
        report = case when i.mode = 'share' and exists (select 1 from public.connections k where k.id = i.connection_id and k.status = 'accepted') then 'not_mine' end, report_note = null
        where i.id = item.id;
      return null;
    end if;
    if exists (select 1 from public.shared_items i where i.source_transaction_id = old.id) then perform public.sync_shared_transaction(old.id); end if;
    return null;
  end if;
  if exists (select 1 from public.connections k where k.requester = new.owner_id and k.status = 'accepted') then
    perform public.sync_shared_transaction(new.id);
  end if;
  return null;
end;
$$;
-- Deferred: a shared expense and its parts are written together, and are read here once complete.
drop trigger if exists transactions_share_change on public.transactions;
create constraint trigger transactions_share_change
  after insert or update or delete on public.transactions
  deferrable initially deferred
  for each row execute function public.share_transaction_change();

-- The link between a name and an account follows the accepted connection. The app cannot set it by hand.
create or replace function public.link_group_member()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.linked_user_id is not null and lower(trim(new.display_name)) <> lower(trim(old.display_name)) then
    new.linked_user_id := old.linked_user_id; -- renaming someone keeps the connection
    return new;
  end if;
  new.linked_user_id := (select k.recipient from public.connections k
    where k.requester = new.owner_id and k.status = 'accepted' and lower(trim(k.person)) = lower(trim(new.display_name)));
  return new;
end;
$$;
drop trigger if exists group_members_link on public.group_members;
create trigger group_members_link before insert or update of display_name, linked_user_id on public.group_members
  for each row execute function public.link_group_member();

/* ---------- What the app can ask for ---------- */
create or replace function public.request_connection(p_person text, p_email text, p_my_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  address text := lower(trim(coalesce(p_email, '')));
  new_id uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if address !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Write a valid email.'; end if;
  if exists (select 1 from auth.users u where u.id = me and lower(u.email) = address) then raise exception 'That is your own email.'; end if;
  if not exists (select 1 from public.group_members m where m.owner_id = me and lower(trim(m.display_name)) = lower(trim(p_person))) then raise exception 'Add this person first.'; end if;
  if (select count(*) from public.connections k where k.requester = me and k.status = 'pending') >= 50 then raise exception 'You have too many invitations waiting.'; end if;
  insert into public.connections (requester, requester_name, person, recipient_email)
  values (me, left(trim(p_my_name), 60), trim(p_person), address) returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'You already have an invitation or a connection with that person or email.';
end;
$$;

create or replace function public.my_connections()
returns table (id uuid, mine boolean, name text, email text, status text)
language sql stable security definer set search_path = ''
as $$
  select k.id, true, k.person, k.recipient_email, k.status
    from public.connections k where k.requester = auth.uid() and k.status in ('pending', 'accepted')
  union all
  select k.id, false, k.requester_name, u.email::text, k.status
    from public.connections k join auth.users u on u.id = k.requester
    where (k.status = 'accepted' and k.recipient = auth.uid())
       or (k.status = 'pending' and k.recipient_email = (select lower(me.email) from auth.users me where me.id = auth.uid() and me.email_confirmed_at is not null));
$$;

create or replace function public.answer_connection(p_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.connections%rowtype;
begin
  select * into k from public.connections c where c.id = p_id and c.status = 'pending'
    and c.recipient_email = (select lower(u.email) from auth.users u where u.id = me and u.email_confirmed_at is not null) for update;
  if k.id is null then raise exception 'This invitation is no longer available.'; end if;
  update public.connections set recipient = me, status = case when p_accept then 'accepted' else 'declined' end, accepted_at = case when p_accept then now() end where id = k.id;
  if p_accept then
    update public.group_members m set display_name = m.display_name where m.owner_id = k.requester and lower(trim(m.display_name)) = lower(trim(k.person));
  end if;
end;
$$;

-- Either side can end it. What is already in each ledger stays there and stops changing.
create or replace function public.end_connection(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  k public.connections%rowtype;
begin
  select * into k from public.connections c where c.id = p_id and c.status in ('pending', 'accepted') and (c.requester = auth.uid() or c.recipient = auth.uid()) for update;
  if k.id is null then raise exception 'This connection is no longer available.'; end if;
  update public.connections set status = 'ended' where id = k.id;
  update public.group_members m set linked_user_id = null where m.owner_id = k.requester and m.linked_user_id = k.recipient;
  update public.shared_items set status = 'cancelled', updated_at = now() where connection_id = k.id and status in ('waiting', 'info');
  update public.shared_items set report = null, report_note = null where connection_id = k.id;
end;
$$;

create or replace function public.accept_shared_item(p_id uuid, p_account uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  item public.shared_items%rowtype;
  from_name text;
  person record;
  part record;
  new_id uuid;
begin
  select i.* into item from public.shared_items i where i.id = p_id and i.recipient = me and i.status = 'waiting' for update;
  if item.id is null then raise exception 'This is no longer waiting for you.'; end if;
  if not exists (select 1 from public.accounts a where a.id = p_account and a.owner_id = me and a.is_active and a.currency = item.currency) then
    raise exception 'Choose one of your % accounts.', item.currency;
  end if;
  select k.requester_name into from_name from public.connections k where k.id = item.connection_id;
  select * into person from public.shared_member(me, from_name);
  if item.mode = 'paid' then
    insert into public.transactions (owner_id, type, status, description, occurred_at, amount, currency, category, account_id, group_id, capture_source, confirmed_at)
    select me, 'shared_expense', 'posted', item.description, item.occurred_at, item.share + (select sum((o ->> 'share')::numeric) from jsonb_array_elements(item.others) o), item.currency,
      coalesce((select t.category from public.transactions t where t.id = item.source_transaction_id), 'Other expense'), p_account, person.group_id, 'manual', now()
    returning id into new_id;
    insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount) values (new_id, me, person.group_id, null, true, item.share);
    for part in select o ->> 'name' as name, (o ->> 'share')::numeric as share from jsonb_array_elements(item.others) o loop
      insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount)
      select new_id, me, m.group_id, m.member_id, false, part.share from public.shared_member(me, part.name) m;
    end loop;
  else
    insert into public.transactions (owner_id, type, status, description, occurred_at, amount, currency, account_id, group_id, counterparty_member_id, capture_source, confirmed_at)
    values (me, item.mode, 'posted', case item.mode when 'settlement_paid' then 'Repayment to ' else 'Repayment from ' end || from_name, item.occurred_at, item.share, item.currency, p_account, person.group_id, person.member_id, 'manual', now())
    returning id into new_id;
  end if;
  update public.shared_items set status = 'posted', transaction_id = new_id, category_ready = item.mode <> 'paid', updated_at = now() where id = item.id;
  return new_id;
end;
$$;

create or replace function public.dismiss_shared_item(p_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.shared_items set status = 'dismissed', updated_at = now() where id = p_id and recipient = auth.uid() and status in ('waiting', 'info');
$$;

-- The same dinner can be "Eating Out" for one person and "Food" for another.
create or replace function public.set_shared_category(p_id uuid, p_category text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  copy_id uuid;
begin
  if length(trim(coalesce(p_category, ''))) not between 1 and 60 then raise exception 'Choose a category.'; end if;
  update public.shared_items set category_ready = true where id = p_id and recipient = auth.uid() and transaction_id is not null returning transaction_id into copy_id;
  update public.transactions set category = trim(p_category), updated_at = now() where id = copy_id and owner_id = auth.uid();
end;
$$;

create or replace function public.report_shared_item(p_id uuid, p_note text)
returns void
language sql security definer set search_path = ''
as $$
  update public.shared_items i set report = 'wrong', report_note = nullif(left(trim(coalesce(p_note, '')), 200), ''), updated_at = now()
  where i.id = p_id and i.recipient = auth.uid() and i.status = 'posted'
    and exists (select 1 from public.connections k where k.id = i.connection_id and k.status = 'accepted');
$$;

create or replace function public.resolve_shared_report(p_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.shared_items set report = null, report_note = null where id = p_id and sender = auth.uid();
$$;

revoke all on function public.shared_member(uuid, text), public.drop_shared_copy(uuid, text), public.sync_shared_transaction(uuid),
  public.share_transaction_change(), public.link_group_member() from public, anon, authenticated;
revoke all on function public.request_connection(text, text, text), public.my_connections(), public.answer_connection(uuid, boolean), public.end_connection(uuid),
  public.accept_shared_item(uuid, uuid), public.dismiss_shared_item(uuid), public.set_shared_category(uuid, text), public.report_shared_item(uuid, text), public.resolve_shared_report(uuid)
  from public, anon, authenticated;
grant execute on function public.request_connection(text, text, text), public.my_connections(), public.answer_connection(uuid, boolean), public.end_connection(uuid),
  public.accept_shared_item(uuid, uuid), public.dismiss_shared_item(uuid), public.set_shared_category(uuid, text), public.report_shared_item(uuid, text), public.resolve_shared_report(uuid)
  to authenticated;
notify pgrst, 'reload schema';
