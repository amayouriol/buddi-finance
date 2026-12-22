-- People write down a dinner first and invite their friend after. An accepted connection now also shares what was
-- added from one day before the invitation, instead of only what is added after accepting. Imports stay private.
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
    where k.status = 'accepted' and t.id is not null and k.requester = t.owner_id and t.created_at >= k.created_at - interval '1 day'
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

create or replace function public.answer_connection(p_id uuid, p_accept boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  k public.connections%rowtype;
  recent record;
begin
  select * into k from public.connections c where c.id = p_id and c.status = 'pending'
    and c.recipient_email = (select lower(u.email) from auth.users u where u.id = me and u.email_confirmed_at is not null) for update;
  if k.id is null then raise exception 'This invitation is no longer available.'; end if;
  update public.connections set recipient = me, status = case when p_accept then 'accepted' else 'declined' end, accepted_at = case when p_accept then now() end where id = k.id;
  if p_accept then
    update public.group_members m set display_name = m.display_name where m.owner_id = k.requester and lower(trim(m.display_name)) = lower(trim(k.person));
    for recent in select t.id from public.transactions t where t.owner_id = k.requester and t.created_at >= k.created_at - interval '1 day' order by t.created_at loop
      perform public.sync_shared_transaction(recent.id);
    end loop;
  end if;
end;
$$;

-- Connections that were already accepted get their recent expenses too. Running this again changes nothing.
do $$
declare
  recent record;
begin
  for recent in select distinct t.id, t.created_at from public.transactions t join public.connections k on k.requester = t.owner_id
    where k.status = 'accepted' and t.created_at >= k.created_at - interval '1 day' order by t.created_at loop
    perform public.sync_shared_transaction(recent.id);
  end loop;
end;
$$;
notify pgrst, 'reload schema';
