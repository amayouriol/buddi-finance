-- Private import provenance for the import-first MVP.
-- Source files and unapproved row values stay in the browser.

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  source_sha256 text not null
    check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_format text not null
    check (source_format in ('csv', 'xlsx')),
  source_sheet text,
  mapping_version text not null default 'v1'
    check (length(trim(mapping_version)) > 0),
  column_mapping jsonb not null default '{}'::jsonb
    check (jsonb_typeof(column_mapping) = 'object'),
  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed', 'failed')),
  source_row_count integer not null default 0 check (source_row_count >= 0),
  approved_row_count integer not null default 0 check (approved_row_count >= 0),
  excluded_row_count integer not null default 0 check (excluded_row_count >= 0),
  imported_row_count integer not null default 0 check (imported_row_count >= 0),
  failed_row_count integer not null default 0 check (failed_row_count >= 0),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (id, owner_id),
  unique (owner_id, source_sha256),
  check (approved_row_count + excluded_row_count <= source_row_count),
  check (imported_row_count + failed_row_count <= approved_row_count),
  check (
    (status = 'in_progress' and finished_at is null)
    or (status in ('completed', 'failed') and finished_at is not null)
  ),
  check (
    status <> 'completed'
    or (imported_row_count = approved_row_count and failed_row_count = 0)
  )
);

comment on table public.import_batches is
  'Owner-private metadata for explicit CSV/XLSX imports. The source workbook and unapproved row values are not stored here.';
comment on column public.import_batches.source_sha256 is
  'Lowercase SHA-256 of the source file; unique per owner so the same file resumes or returns the existing batch instead of importing twice.';
comment on column public.import_batches.column_mapping is
  'Field-to-header mapping only; never store source row values in this JSON.';

create index import_batches_owner_created_idx
  on public.import_batches (owner_id, created_at desc);

create table public.import_rows (
  id uuid primary key default gen_random_uuid(),
  import_batch_id uuid not null,
  owner_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  source_sheet text not null default '',
  source_row_number integer not null check (source_row_number > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'imported', 'excluded', 'failed')),
  outcome_code text
    check (outcome_code is null or outcome_code ~ '^[a-z0-9_]{1,80}$'),
  transaction_id uuid,
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  unique (import_batch_id, source_sheet, source_row_number),
  foreign key (import_batch_id, owner_id)
    references public.import_batches (id, owner_id) on delete cascade,
  foreign key (transaction_id, owner_id)
    references public.transactions (id, owner_id) on delete set null (transaction_id)
);

comment on table public.import_rows is
  'Minimal source-row provenance and review outcome; original cell values and error text are intentionally kept out of the database.';
comment on column public.import_rows.outcome_code is
  'Machine-readable issue or exclusion code only; do not put descriptions or source data here.';

create index import_rows_batch_status_idx
  on public.import_rows (import_batch_id, status);
create unique index import_rows_transaction_unique_idx
  on public.import_rows (transaction_id)
  where transaction_id is not null;

alter table public.import_batches enable row level security;
alter table public.import_rows enable row level security;

revoke all on table public.import_batches, public.import_rows from anon, authenticated;
grant select, insert, update on table public.import_batches, public.import_rows to authenticated;

create policy import_batches_select_owner on public.import_batches
  for select to authenticated using (owner_id = (select auth.uid()));
create policy import_batches_insert_owner on public.import_batches
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy import_batches_update_owner on public.import_batches
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy import_rows_select_owner on public.import_rows
  for select to authenticated using (owner_id = (select auth.uid()));
create policy import_rows_insert_owner on public.import_rows
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy import_rows_update_owner on public.import_rows
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
