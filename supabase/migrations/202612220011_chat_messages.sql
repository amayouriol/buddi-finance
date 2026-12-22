-- The conversation with Buddy belongs to the account, not to one browser. Until now it was lost on signing out, or on opening Buddi from another address or device.
-- Each person only reaches their own messages. A message is what was asked or answered, as it was shown. It can be added and deleted, never rewritten.
create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body jsonb not null check (jsonb_typeof(body) = 'object' and body ->> 'who' in ('me', 'buddy') and jsonb_typeof(body -> 'text') = 'string' and pg_column_size(body) <= 20000),
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_owner_idx on public.chat_messages (owner_id, id desc);

alter table public.chat_messages enable row level security;

revoke all on table public.chat_messages from public, anon, authenticated;
grant select, delete on table public.chat_messages to authenticated;
grant insert (body) on table public.chat_messages to authenticated;
drop policy if exists chat_messages_owner on public.chat_messages;
create policy chat_messages_owner on public.chat_messages for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
notify pgrst, 'reload schema';
