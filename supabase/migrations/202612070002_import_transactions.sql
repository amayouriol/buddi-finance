-- Let imports retry safely and allow same-named accounts in different
-- currencies. Source workbook cells remain browser-only.

drop index if exists public.accounts_owner_name_unique;
create unique index accounts_owner_name_currency_unique
  on public.accounts (owner_id, lower(name), currency);

alter table public.transactions
  add column import_batch_id uuid,
  add column import_source_row_number integer;

alter table public.transactions
  add constraint transactions_import_batch_owner_fk
    foreign key (import_batch_id, owner_id)
    references public.import_batches (id, owner_id),
  add constraint transactions_import_source_row_positive
    check (import_source_row_number is null or import_source_row_number > 0),
  add constraint transactions_import_source_pair_check
    check ((import_batch_id is null) = (import_source_row_number is null));

create unique index transactions_import_source_unique_idx
  on public.transactions (import_batch_id, import_source_row_number)
  where import_batch_id is not null;

drop index if exists public.import_rows_transaction_unique_idx;
