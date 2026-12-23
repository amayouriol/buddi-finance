-- A bill split by what each person had keeps its lines in transactions.note, as 'bill:' and JSON:
-- {"v":1,"items":[{"n":"Pizza","p":24,"w":["me","<group_members.id>"]}],"tax":2,"tip":4}
-- The person it was shared with can read only the lines they had, with their part of each one.
create or replace function public.my_bill_lines(p_item uuid)
returns table (line text, part numeric, people integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  saved text;
  bill jsonb;
  mine text[];
begin
  select t.note, array_agg(m.id::text) into saved, mine
    from public.shared_items i
    join public.transactions t on t.id = i.source_transaction_id and t.owner_id = i.sender
    join public.group_members m on m.owner_id = i.sender and m.linked_user_id = i.recipient
    where i.id = p_item and i.recipient = auth.uid() and i.status in ('posted', 'waiting') and i.mode in ('share', 'paid')
    group by t.note;
  if saved is null or left(saved, 5) <> 'bill:' then return; end if;
  begin
    bill := substr(saved, 6)::jsonb;
    return query
      select left(item ->> 'n', 80), round((item ->> 'p')::numeric / greatest(jsonb_array_length(item -> 'w'), 1), 2), jsonb_array_length(item -> 'w')
      from jsonb_array_elements(bill -> 'items') with ordinality as listed(item, place)
      where (item -> 'w') ?| mine
      order by place limit 100;
  exception when others then return; -- a note written by hand is not a bill
  end;
end;
$$;
revoke all on function public.my_bill_lines(uuid) from public, anon, authenticated;
grant execute on function public.my_bill_lines(uuid) to authenticated;
notify pgrst, 'reload schema';
