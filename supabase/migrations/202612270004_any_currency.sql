-- Any ISO-style currency code (three capital letters), not only USD and PEN.
-- Relaxing only: the old rule allowed two values, the new one allows any three-letter code, so no existing row can fail.
-- Same rule the trips table already uses.
alter table public.accounts drop constraint accounts_currency_check;
alter table public.accounts add constraint accounts_currency_check check (currency ~ '^[A-Z]{3}$');

alter table public.transactions drop constraint transactions_currency_check;
alter table public.transactions add constraint transactions_currency_check check (currency ~ '^[A-Z]{3}$');

alter table public.transactions drop constraint transactions_destination_currency_check;
alter table public.transactions add constraint transactions_destination_currency_check check (destination_currency is null or destination_currency ~ '^[A-Z]{3}$');

alter table public.budgets drop constraint budgets_currency_check;
alter table public.budgets add constraint budgets_currency_check check (currency ~ '^[A-Z]{3}$');

alter table public.shared_items drop constraint shared_items_currency_check;
alter table public.shared_items add constraint shared_items_currency_check check (currency ~ '^[A-Z]{3}$');

alter table public.profiles drop constraint profiles_default_currency_check;
alter table public.profiles add constraint profiles_default_currency_check check (default_currency ~ '^[A-Z]{3}$');

notify pgrst, 'reload schema';
