-- Shared expenses and imported history count once.
-- 1. A row of someone's own bank history can BE the shared payment: it is turned into it, never added again.
-- 2. Nothing the other person edits or deletes moves an account of yours: Buddi asks first.
-- 3. An account remembers up to which day its history was imported; before that day nothing new can move it.
-- 4. An invitation shares the expense it came from and what is dated from that day on. What was pending before can
--    arrive as one starting balance, which moves no account and is not spending.

alter table public.accounts add column if not exists history_through date;
comment on column public.accounts.history_through is 'Last day covered by imported history. A shared payment of that day or earlier must be one of its rows, or move no account.';
update public.accounts a set history_through = covered.last_day
  from (
    select moved.account_id, max((t.occurred_at at time zone 'UTC')::date) as last_day
    from public.transactions t cross join lateral (values (t.account_id), (t.source_account_id), (t.destination_account_id)) as moved(account_id)
    where t.capture_source = 'import' and moved.account_id is not null group by moved.account_id
  ) covered
  where covered.account_id = a.id and a.history_through is null;

alter table public.connections
  add column if not exists share_from date,                              -- empty: made before this rule, and keeps the old one
  add column if not exists first_transaction_id uuid,                    -- the expense the invitation came from
  add column if not exists awaits_first boolean not null default false,  -- invited while writing an expense that is not saved yet
  add column if not exists opening_offered boolean not null default false,
  add column if not exists opening jsonb,                                -- what was accepted: [{"currency":"USD","amount":20}], above zero when the recipient owes
  add column if not exists opening_ids uuid[] not null default '{}';     -- the recipient's records of it

alter table public.shared_items
  add column if not exists linked boolean not null default false,        -- transaction_id is the recipient's own record, not a copy
  add column if not exists original jsonb;                               -- what that record was before
alter table public.shared_items drop constraint if exists shared_items_status_check;
-- changed / withdrawn: the sender changed or deleted it after the recipient had confirmed it. The recipient's record waits for them.
alter table public.shared_items add constraint shared_items_status_check
  check (status in ('posted', 'waiting', 'info', 'removed', 'dismissed', 'cancelled', 'changed', 'withdrawn'));

/* ---------- Internal helpers ---------- */
-- Whether a record of the requester goes to the recipient of this connection.
create or replace function public.shared_travels(k public.connections, t public.transactions)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select t.status = 'posted' and t.type in ('shared_expense', 'settlement_received', 'settlement_paid')
    and not exists (select 1 from public.shared_items i where i.transaction_id = t.id) -- a copy is never shared again
    and case
      when t.id = k.first_transaction_id then true
      when k.share_from is null then t.capture_source <> 'import' and t.created_at >= k.created_at - interval '1 day'
      else (t.occurred_at at time zone 'UTC')::date >= k.share_from
    end;
$$;

-- What was pending between both, leaving out what already has its own record on the other side.
create or replace function public.shared_opening(k public.connections)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  other uuid := coalesce(k.recipient, (select u.id from auth.users u where lower(u.email) = k.recipient_email limit 1));
  result jsonb;
begin
  with people as (
    select m.id from public.group_members m where m.owner_id = k.requester
      and (m.linked_user_id = other or lower(trim(m.display_name)) = lower(trim(k.person)))
  ), records as (
    select t.* from public.transactions t where t.owner_id = k.requester and t.status = 'posted'
      and not public.shared_travels(k, t)
      and not exists (select 1 from public.shared_items i where i.source_transaction_id = t.id and i.recipient = other and i.status <> 'cancelled')
      and not exists (select 1 from public.shared_items i where i.transaction_id = t.id and i.sender = other)
      and not exists (select 1 from public.connections b where b.requester = other and b.recipient = k.requester and t.id = any (b.opening_ids))
  ), effects as (
    select t.currency, -s.share_amount as amount from records t join public.transaction_splits s on s.transaction_id = t.id and s.is_owner
      where t.type = 'shared_expense' and t.payer_member_id in (select id from people)
    union all
    select t.currency, s.share_amount from records t join public.transaction_splits s on s.transaction_id = t.id
      where t.type = 'shared_expense' and t.payer_member_id is null and s.group_member_id in (select id from people)
    union all
    select t.currency, case when t.type in ('shared_receivable', 'settlement_paid') or (t.type = 'shared_balance_adjustment' and t.adjustment_direction = 'increase') then t.amount else -t.amount end
      from records t where t.type in ('shared_receivable', 'settlement_paid', 'settlement_received', 'shared_balance_adjustment') and t.counterparty_member_id in (select id from people)
    union all
    select part ->> 'currency', -(part ->> 'amount')::numeric from public.connections p cross join lateral jsonb_array_elements(p.opening) part
      where p.requester = k.requester and p.recipient = other and p.id <> k.id and p.opening is not null
  ), totals as (select currency, sum(amount) as amount from effects group by currency having sum(amount) <> 0)
  select jsonb_agg(jsonb_build_object('currency', currency, 'amount', amount) order by currency) into result from totals;
  return result;
end;
$$;

-- The recipient's part of something the other person paid. It moves no account.
create or replace function public.write_share_copy(p_item uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.shared_items%rowtype;
  t public.transactions%rowtype;
  from_name text;
  person record;
begin
  select * into item from public.shared_items where id = p_item;
  select * into t from public.transactions where id = item.source_transaction_id;
  select coalesce((select m.display_name from public.group_members m where m.id = t.payer_member_id), k.requester_name) into from_name from public.connections k where k.id = item.connection_id;
  select * into person from public.shared_member(item.recipient, from_name);
  if item.transaction_id is null then
    insert into public.transactions (owner_id, type, status, description, occurred_at, amount, currency, category, group_id, payer_member_id, capture_source, confirmed_at)
    values (item.recipient, 'shared_expense', 'posted', item.description, item.occurred_at, item.share, item.currency, t.category, person.group_id, person.member_id, 'manual', now())
    returning id into item.transaction_id;
    update public.shared_items set transaction_id = item.transaction_id, category_ready = false where id = item.id;
  else
    update public.transactions set description = item.description, occurred_at = item.occurred_at, amount = item.share, currency = item.currency,
      group_id = person.group_id, payer_member_id = person.member_id, updated_at = now() where id = item.transaction_id;
    delete from public.transaction_splits where transaction_id = item.transaction_id;
  end if;
  insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount)
  values (item.transaction_id, item.recipient, person.group_id, null, true, item.share);
end;
$$;

-- Who had a part in a bill the recipient paid.
create or replace function public.write_paid_parts(p_item uuid, p_transaction uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.shared_items%rowtype;
  from_name text;
  person record;
  part record;
begin
  select * into item from public.shared_items where id = p_item;
  select k.requester_name into from_name from public.connections k where k.id = item.connection_id;
  select * into person from public.shared_member(item.recipient, from_name);
  delete from public.transaction_splits where transaction_id = p_transaction;
  insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount) values (p_transaction, item.recipient, person.group_id, null, true, item.share);
  for part in select o ->> 'name' as name, (o ->> 'share')::numeric as share from jsonb_array_elements(item.others) o loop
    insert into public.transaction_splits (transaction_id, owner_id, group_id, group_member_id, is_owner, share_amount)
    select p_transaction, item.recipient, m.group_id, m.member_id, false, part.share from public.shared_member(item.recipient, part.name) m;
  end loop;
end;
$$;

create or replace function public.shared_total(i public.shared_items)
returns numeric
language sql immutable set search_path = ''
as $$
  select i.share + case when i.mode = 'paid' then coalesce((select sum((o ->> 'share')::numeric) from jsonb_array_elements(i.others) o), 0) else 0 end;
$$;

-- Lets go of the recipient's record: their own row goes back to what it was, a copy is taken out.
create or replace function public.drop_shared_copy(p_item uuid, p_status text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.shared_items%rowtype;
begin
  select * into item from public.shared_items i where i.id = p_item for update;
  update public.shared_items set status = p_status, transaction_id = null, linked = false, original = null, report = null, report_note = null, updated_at = now() where id = p_item;
  if item.transaction_id is null then return; end if;
  if not item.linked then delete from public.transactions t where t.id = item.transaction_id; return; end if;
  -- If they changed what it is in the meantime, their choice stays.
  if exists (select 1 from public.transactions t where t.id = item.transaction_id and t.account_id is not null and t.type = item.original ->> 'as') then
    delete from public.transaction_splits where transaction_id = item.transaction_id;
    update public.transactions set type = item.original ->> 'type', category = item.original ->> 'category', group_id = null, payer_member_id = null, counterparty_member_id = null, updated_at = now()
      where id = item.transaction_id;
  end if;
end;
$$;

create or replace function public.sync_shared_transaction(p_transaction uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.transactions%rowtype;
  c public.connections%rowtype;
  item public.shared_items%rowtype;
  wanted_mode text;
  wanted_share numeric(18, 2);
  wanted_others jsonb;
  changed boolean;
  confirmed boolean;
begin
  select * into t from public.transactions where id = p_transaction;
  if t.id is not null and exists (select 1 from public.shared_items i where i.transaction_id = t.id) then return; end if;

  for c in
    select k.* from public.connections k
    where k.status = 'accepted' and t.id is not null and k.requester = t.owner_id
      and t.status = 'posted' and t.type in ('shared_expense', 'settlement_received', 'settlement_paid')
      and (public.shared_travels(k, t) or exists (select 1 from public.shared_items i where i.source_transaction_id = t.id and i.recipient = k.recipient))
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
    -- A record the recipient confirmed by hand. Everything that arrives by itself is a part paid by someone else.
    confirmed := item.transaction_id is not null and not exists (
      select 1 from public.transactions r where r.id = item.transaction_id and r.type = 'shared_expense' and r.payer_member_id is not null);
    if wanted_mode is null then
      if item.id is not null and confirmed then
        update public.shared_items set status = 'withdrawn', updated_at = now() where id = item.id and status <> 'withdrawn';
      elsif item.id is not null and item.status <> 'cancelled' then perform public.drop_shared_copy(item.id, 'cancelled'); end if;
      continue;
    end if;

    changed := item.id is null or item.status in ('cancelled', 'withdrawn') or item.mode <> wanted_mode or item.share <> wanted_share
      or item.currency <> t.currency or item.others is distinct from wanted_others;
    -- What the person removed or set aside comes back only if their part changed.
    if not changed and item.status in ('removed', 'dismissed') then continue; end if;
    if item.id is null then
      insert into public.shared_items (connection_id, sender, recipient, source_transaction_id, mode, status, description, occurred_at, currency, share, others)
      values (c.id, t.owner_id, c.recipient, t.id, wanted_mode, case wanted_mode when 'share' then 'posted' when 'info' then 'info' else 'waiting' end, t.description, t.occurred_at, t.currency, wanted_share, wanted_others)
      returning * into item;
    else
      update public.shared_items i set connection_id = c.id, mode = wanted_mode, description = t.description, occurred_at = t.occurred_at, currency = t.currency,
          share = wanted_share, others = wanted_others, updated_at = now(),
          report = case when changed then null else i.report end, report_note = case when changed then null else i.report_note end,
          status = case when not changed then i.status when confirmed then 'changed' when wanted_mode = 'share' then 'posted' when wanted_mode = 'info' then 'info' else 'waiting' end
        where i.id = item.id returning * into item;
      -- A part that arrived by itself, for something that is no longer that.
      if changed and not confirmed and item.transaction_id is not null and wanted_mode <> 'share' then perform public.drop_shared_copy(item.id, item.status); end if;
    end if;

    if confirmed then
      -- Only words and days follow the sender, never an amount, and never over the recipient's own row.
      if item.status = 'posted' and not item.linked then
        update public.transactions set occurred_at = t.occurred_at, updated_at = now(),
          description = case when wanted_mode = 'paid' then t.description else description end where id = item.transaction_id;
      end if;
    elsif wanted_mode = 'share' then
      perform public.write_share_copy(item.id);
    end if;
  end loop;

  -- The record is gone, or it is no longer something to share.
  if t.id is null or t.status <> 'posted' or t.type not in ('shared_expense', 'settlement_received', 'settlement_paid') then
    for item in select i.* from public.shared_items i join public.connections k on k.id = i.connection_id
      where i.source_transaction_id = p_transaction and i.status not in ('cancelled', 'withdrawn') and k.status = 'accepted' loop
      if item.transaction_id is not null and not exists (select 1 from public.transactions r where r.id = item.transaction_id and r.type = 'shared_expense' and r.payer_member_id is not null) then
        update public.shared_items set status = 'withdrawn', updated_at = now() where id = item.id;
      else
        perform public.drop_shared_copy(item.id, 'cancelled');
      end if;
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
      update public.shared_items i set transaction_id = null, linked = false, original = null, updated_at = now(),
        status = case when i.status = 'withdrawn' then 'cancelled' when i.mode = 'share' then 'removed' else 'dismissed' end,
        report = case when i.mode = 'share' and i.status <> 'withdrawn' and exists (select 1 from public.connections k where k.id = i.connection_id and k.status = 'accepted') then 'not_mine' end, report_note = null
        where i.id = item.id;
      return null;
    end if;
    if exists (select 1 from public.shared_items i where i.source_transaction_id = old.id) then perform public.sync_shared_transaction(old.id); end if;
    return null;
  end if;
  -- The expense that was being written when the person was invited.
  if new.type = 'shared_expense' and new.status = 'posted' then
    update public.connections k set first_transaction_id = new.id, awaits_first = false
      where k.requester = new.owner_id and k.awaits_first and k.status in ('pending', 'accepted') and k.created_at > now() - interval '1 hour'
        and exists (select 1 from public.group_members m where lower(trim(m.display_name)) = lower(trim(k.person)) and (m.id = new.payer_member_id
          or m.id in (select s.group_member_id from public.transaction_splits s where s.transaction_id = new.id)));
  end if;
  if exists (select 1 from public.connections k where k.requester = new.owner_id and k.status = 'accepted') then
    perform public.sync_shared_transaction(new.id);
  end if;
  return null;
end;
$$;

/* ---------- What the app can ask for ---------- */
drop function if exists public.request_connection(text, text, text);
create or replace function public.request_connection(p_person text, p_email text, p_my_name text, p_expense uuid default null, p_writing boolean default false, p_opening boolean default false, p_today date default null)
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
  if p_expense is not null and not exists (select 1 from public.transactions t where t.id = p_expense and t.owner_id = me) then raise exception 'This expense is no longer available.'; end if;
  if (select count(*) from public.connections k where k.requester = me and k.status = 'pending') >= 50 then raise exception 'You have too many invitations waiting.'; end if;
  insert into public.connections (requester, requester_name, person, recipient_email, share_from, first_transaction_id, awaits_first, opening_offered)
  values (me, left(trim(p_my_name), 60), trim(p_person), address,
    -- Today where the person is, which can be a day away from the server's.
    case when p_today between current_date - 1 and current_date + 1 then p_today else current_date end,
    p_expense, p_expense is null and coalesce(p_writing, false), coalesce(p_opening, false)) returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'You already have an invitation or a connection with that person or email.';
end;
$$;

drop function if exists public.my_connections();
create or replace function public.my_connections()
returns table (id uuid, mine boolean, name text, email text, status text, since date, opening jsonb, opening_ids uuid[], first_title text, first_date date)
language sql stable security definer set search_path = ''
as $$
  select k.id, k.requester = auth.uid(), case when k.requester = auth.uid() then k.person else k.requester_name end,
      case when k.requester = auth.uid() then k.recipient_email else u.email::text end, k.status, k.share_from,
      case when k.status = 'accepted' then k.opening when k.opening_offered then public.shared_opening(k) end,
      case when k.requester = auth.uid() then '{}'::uuid[] else k.opening_ids end,
      t.description, (t.occurred_at at time zone 'UTC')::date
    from public.connections k join auth.users u on u.id = k.requester
    left join public.transactions t on t.id = k.first_transaction_id and t.owner_id = k.requester and t.status = 'posted' and t.type = 'shared_expense'
      -- Only while that person is still in it.
      and exists (select 1 from public.group_members m where lower(trim(m.display_name)) = lower(trim(k.person)) and (m.id = t.payer_member_id
        or m.id in (select s.group_member_id from public.transaction_splits s where s.transaction_id = t.id)))
    where (k.requester = auth.uid() and k.status in ('pending', 'accepted'))
       or (k.status = 'accepted' and k.recipient = auth.uid())
       or (k.status = 'pending' and k.recipient_email = (select lower(me.email) from auth.users me where me.id = auth.uid() and me.email_confirmed_at is not null));
$$;

-- What someone would send with an invitation today, before sending it.
create or replace function public.opening_preview(p_person text, p_expense uuid default null, p_today date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  draft public.connections%rowtype;
begin
  draft.id := gen_random_uuid(); draft.requester := auth.uid(); draft.person := p_person; draft.recipient_email := ''; draft.share_from := coalesce(p_today, current_date); draft.first_transaction_id := p_expense; draft.created_at := now();
  return public.shared_opening(draft);
end;
$$;

drop function if exists public.answer_connection(uuid, boolean);
create or replace function public.answer_connection(p_id uuid, p_accept boolean, p_opening boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.connections%rowtype;
  recent record;
  person record;
  part record;
  new_id uuid;
begin
  select * into k from public.connections c where c.id = p_id and c.status = 'pending'
    and c.recipient_email = (select lower(u.email) from auth.users u where u.id = me and u.email_confirmed_at is not null) for update;
  if k.id is null then raise exception 'This invitation is no longer available.'; end if;
  update public.connections set recipient = me, status = case when p_accept then 'accepted' else 'declined' end, accepted_at = case when p_accept then now() end where id = k.id returning * into k;
  if not p_accept then return; end if;
  update public.group_members m set display_name = m.display_name where m.owner_id = k.requester and lower(trim(m.display_name)) = lower(trim(k.person));
  if p_opening and k.opening_offered then
    k.opening := public.shared_opening(k);
    for part in select o ->> 'currency' as currency, (o ->> 'amount')::numeric as amount from jsonb_array_elements(k.opening) o loop
      select * into person from public.shared_member(me, k.requester_name);
      insert into public.transactions (owner_id, type, status, description, note, occurred_at, amount, currency, adjustment_direction, group_id, counterparty_member_id, capture_source, confirmed_at)
      values (me, 'shared_balance_adjustment', 'posted', left('Starting balance with ' || k.requester_name, 200),
        'Shared expenses that ' || k.requester_name || ' recorded before you connected, added up into one amount. It moved none of your accounts and is not part of your spending. Ask ' || k.requester_name || ' for the details.',
        coalesce(k.share_from, current_date) + time '12:00', abs(part.amount), part.currency, case when part.amount > 0 then 'decrease' else 'increase' end, person.group_id, person.member_id, 'manual', now())
      returning id into new_id;
      k.opening_ids := k.opening_ids || new_id;
    end loop;
    update public.connections set opening = k.opening, opening_ids = k.opening_ids where id = k.id;
  end if;
  for recent in select t.id from public.transactions t where t.owner_id = k.requester and public.shared_travels(k, t) order by t.occurred_at, t.created_at loop
    perform public.sync_shared_transaction(recent.id);
  end loop;
end;
$$;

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
  -- What the recipient had confirmed stays as they have it.
  update public.shared_items set status = 'posted', updated_at = now() where connection_id = k.id and status = 'changed';
  update public.shared_items set status = 'cancelled', transaction_id = null, linked = false, original = null, updated_at = now() where connection_id = k.id and status = 'withdrawn';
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
  account public.accounts%rowtype;
  from_name text;
  person record;
  new_id uuid;
begin
  select i.* into item from public.shared_items i where i.id = p_id and i.recipient = me and i.status = 'waiting' for update;
  if item.id is null then raise exception 'This is no longer waiting for you.'; end if;
  select * into account from public.accounts a where a.id = p_account and a.owner_id = me and a.is_active and a.currency = item.currency;
  if account.id is null then raise exception 'Choose one of your % accounts.', item.currency; end if;
  -- The imported balance already counts everything up to that day.
  if (item.occurred_at at time zone 'UTC')::date <= account.history_through then
    raise exception 'The history of % is already in Buddi up to %. Choose the payment it already has, or save it without moving an account.', account.name, to_char(account.history_through, 'YYYY-MM-DD');
  end if;
  select k.requester_name into from_name from public.connections k where k.id = item.connection_id;
  select * into person from public.shared_member(me, from_name);
  if item.mode = 'paid' then
    insert into public.transactions (owner_id, type, status, description, occurred_at, amount, currency, category, account_id, group_id, capture_source, confirmed_at)
    values (me, 'shared_expense', 'posted', item.description, item.occurred_at, public.shared_total(item), item.currency,
      coalesce((select t.category from public.transactions t where t.id = item.source_transaction_id), 'Other expense'), p_account, person.group_id, 'manual', now())
    returning id into new_id;
    perform public.write_paid_parts(item.id, new_id);
  else
    insert into public.transactions (owner_id, type, status, description, occurred_at, amount, currency, account_id, group_id, counterparty_member_id, capture_source, confirmed_at)
    values (me, item.mode, 'posted', case item.mode when 'settlement_paid' then 'Repayment to ' else 'Repayment from ' end || from_name, item.occurred_at, item.share, item.currency, p_account, person.group_id, person.member_id, 'manual', now())
    returning id into new_id;
  end if;
  update public.shared_items set status = 'posted', transaction_id = new_id, linked = false, original = null, category_ready = item.mode <> 'paid', updated_at = now() where id = item.id;
  return new_id;
end;
$$;

-- "It is this one": a record the person already has becomes the shared payment. Same account, same amount, so no balance moves.
create or replace function public.link_shared_item(p_id uuid, p_transaction uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  item public.shared_items%rowtype;
  t public.transactions%rowtype;
  from_name text;
  person record;
  new_type text;
begin
  select i.* into item from public.shared_items i where i.id = p_id and i.recipient = me and i.status = 'waiting' for update;
  if item.id is null then raise exception 'This is no longer waiting for you.'; end if;
  select * into t from public.transactions r where r.id = p_transaction and r.owner_id = me and r.status = 'posted'
    and r.type = case when item.mode = 'settlement_received' then 'income' else 'personal_expense' end for update;
  if t.id is null or exists (select 1 from public.shared_items i where i.transaction_id = t.id) then raise exception 'That record cannot be used. Choose another one.'; end if;
  if t.currency <> item.currency or t.amount <> public.shared_total(item) then raise exception 'The amounts are not the same, so they cannot be the same payment.'; end if;
  select k.requester_name into from_name from public.connections k where k.id = item.connection_id;
  select * into person from public.shared_member(me, from_name);
  new_type := case when item.mode = 'paid' then 'shared_expense' else item.mode end;
  update public.transactions set type = new_type, group_id = person.group_id, counterparty_member_id = case when item.mode <> 'paid' then person.member_id end,
    category = case when item.mode = 'paid' then t.category end, confirmed_at = coalesce(confirmed_at, now()), updated_at = now() where id = t.id;
  update public.shared_items set status = 'posted', transaction_id = t.id, linked = true, category_ready = true, updated_at = now(),
    original = jsonb_build_object('type', t.type, 'category', t.category, 'as', new_type) where id = item.id;
  if item.mode = 'paid' then perform public.write_paid_parts(item.id, t.id); end if;
end;
$$;

create or replace function public.unlink_shared_item(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.shared_items i where i.id = p_id and i.recipient = auth.uid() and i.linked and i.status in ('posted', 'changed')) then raise exception 'This is no longer linked.'; end if;
  perform public.drop_shared_copy(p_id, (select case when i.mode in ('paid', 'settlement_paid', 'settlement_received') then 'waiting' else 'dismissed' end from public.shared_items i where i.id = p_id));
end;
$$;

-- For a payment that is in no account here: only what both owe each other changes.
create or replace function public.keep_shared_item(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  item public.shared_items%rowtype;
  from_name text;
  person record;
  part numeric;
  new_id uuid;
begin
  select i.* into item from public.shared_items i where i.id = p_id and i.recipient = me and i.status = 'waiting' for update;
  if item.id is null then raise exception 'This is no longer waiting for you.'; end if;
  select k.requester_name into from_name from public.connections k where k.id = item.connection_id;
  part := case when item.mode = 'paid' then (select sum((o ->> 'share')::numeric) from jsonb_array_elements(item.others) o where o ->> 'name' = from_name) else item.share end;
  if part is null then raise exception 'There is nothing between you and % in this one.', from_name; end if;
  select * into person from public.shared_member(me, from_name);
  insert into public.transactions (owner_id, type, status, description, note, occurred_at, amount, currency, adjustment_direction, group_id, counterparty_member_id, capture_source, confirmed_at)
  values (me, 'shared_balance_adjustment', 'posted', item.description, 'It changed only what you and ' || from_name || ' owe each other. It moved none of your accounts and is not part of your spending.',
    item.occurred_at, part, item.currency, case when item.mode = 'settlement_received' then 'decrease' else 'increase' end, person.group_id, person.member_id, 'manual', now())
  returning id into new_id;
  update public.shared_items set status = 'posted', transaction_id = new_id, linked = false, original = null, category_ready = true, updated_at = now() where id = item.id;
end;
$$;

-- The other person changed or deleted something already confirmed. Yes: follow them. No: leave this record as it is.
create or replace function public.answer_shared_change(p_id uuid, p_follow boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.shared_items%rowtype;
  t public.transactions%rowtype;
  total numeric;
begin
  select i.* into item from public.shared_items i where i.id = p_id and i.recipient = auth.uid() and i.status in ('changed', 'withdrawn') for update;
  if item.id is null then raise exception 'This is no longer waiting for you.'; end if;
  if not p_follow then
    if item.status = 'changed' then update public.shared_items set status = 'posted', updated_at = now() where id = item.id;
    else update public.shared_items set status = 'cancelled', transaction_id = null, linked = false, original = null, updated_at = now() where id = item.id; end if;
    return;
  end if;
  if item.status = 'withdrawn' then perform public.drop_shared_copy(item.id, 'cancelled'); return; end if;
  select * into t from public.transactions r where r.id = item.transaction_id;
  total := public.shared_total(item);
  -- Same kind of record. What the bank charged is a fact, so a row of the person's own keeps its amount.
  if t.currency = item.currency and t.account_id is not null and t.type = (case item.mode when 'paid' then 'shared_expense' else item.mode end) and (not item.linked or t.amount = total) then
    update public.transactions set amount = total, usd_amount_snapshot = case when amount = total then usd_amount_snapshot end, updated_at = now() where id = t.id;
    if item.mode = 'paid' then perform public.write_paid_parts(item.id, t.id); end if;
    update public.shared_items set status = 'posted', updated_at = now() where id = item.id;
    return;
  end if;
  perform public.drop_shared_copy(item.id, case item.mode when 'share' then 'posted' when 'info' then 'info' else 'waiting' end);
  if item.mode = 'share' then perform public.write_share_copy(item.id); end if;
end;
$$;

revoke all on function public.shared_travels(public.connections, public.transactions), public.shared_opening(public.connections), public.write_share_copy(uuid), public.write_paid_parts(uuid, uuid),
  public.shared_total(public.shared_items), public.drop_shared_copy(uuid, text), public.sync_shared_transaction(uuid), public.share_transaction_change() from public, anon, authenticated;
revoke all on function public.request_connection(text, text, text, uuid, boolean, boolean, date), public.my_connections(), public.opening_preview(text, uuid, date), public.answer_connection(uuid, boolean, boolean),
  public.link_shared_item(uuid, uuid), public.unlink_shared_item(uuid), public.keep_shared_item(uuid), public.answer_shared_change(uuid, boolean) from public, anon, authenticated;
grant execute on function public.request_connection(text, text, text, uuid, boolean, boolean, date), public.my_connections(), public.opening_preview(text, uuid, date), public.answer_connection(uuid, boolean, boolean),
  public.link_shared_item(uuid, uuid), public.unlink_shared_item(uuid), public.keep_shared_item(uuid), public.answer_shared_change(uuid, boolean) to authenticated;
notify pgrst, 'reload schema';
