-- The groups where someone connected to you has added you, so Buddi can tell you.
-- Only the group's name and who added you: not its other people, its expenses or its totals.
create or replace function public.my_shared_groups()
returns table (member_id uuid, connection_id uuid, group_name text)
language sql stable security definer set search_path = ''
as $$
  select m.id, k.id, g.name
    from public.group_members m
    join public.groups g on g.id = m.group_id and not g.is_direct
    join public.connections k on k.requester = m.owner_id and k.recipient = m.linked_user_id and k.status = 'accepted'
    where m.linked_user_id = auth.uid();
$$;
revoke all on function public.my_shared_groups() from public, anon, authenticated;
grant execute on function public.my_shared_groups() to authenticated;
notify pgrst, 'reload schema';
