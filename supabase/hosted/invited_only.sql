-- Hosted project only; run once, after the migrations. Not for the local stack, where test accounts are created freely.
-- The first person to enter is the owner. After that, only someone a Buddi user has invited by email can create an account.
create or replace function public.only_invited_people()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- One at a time, so that two people cannot both be the first.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('buddi:first_account'));
  if exists (select 1 from auth.users) and not exists (
    select 1 from public.connections c where c.status in ('pending', 'accepted') and c.recipient_email = lower(new.email)
  ) then
    raise exception 'This email has not been invited to Buddi.';
  end if;
  return new;
end;
$$;
revoke all on function public.only_invited_people() from public, anon, authenticated;
drop trigger if exists only_invited_people on auth.users;
create trigger only_invited_people before insert on auth.users
  for each row execute function public.only_invited_people();
