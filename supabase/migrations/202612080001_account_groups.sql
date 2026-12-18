alter table public.accounts
  add column group_name text not null default 'Other'
  check (length(trim(group_name)) > 0);

comment on column public.accounts.group_name is
  'Owner-defined label used to group and collapse accounts in the workspace sidebar.';
