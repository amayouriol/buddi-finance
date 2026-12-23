-- type_rules also keeps what the AI answered about a name the app did not know, so each name is asked once.
-- The owner's own choice (source 'user') always wins and is stored apart, so undoing it brings the AI answer back.
alter table public.type_rules add column if not exists source text not null default 'user';
alter table public.type_rules add column if not exists category text;
alter table public.type_rules drop constraint if exists type_rules_source_check;
alter table public.type_rules add constraint type_rules_source_check check (source in ('user', 'ai'));
alter table public.type_rules drop constraint if exists type_rules_category_check;
alter table public.type_rules add constraint type_rules_category_check check (category is null or length(trim(category)) between 1 and 60);
alter table public.type_rules drop constraint if exists type_rules_owner_id_scope_match_key;
alter table public.type_rules drop constraint if exists type_rules_owner_scope_match_source_key;
alter table public.type_rules add constraint type_rules_owner_scope_match_source_key unique (owner_id, scope, match, source);
notify pgrst, 'reload schema';
