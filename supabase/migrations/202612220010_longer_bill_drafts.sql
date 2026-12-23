-- A recording can now last up to five minutes, so the words of a draft can be longer. It only widens the limit.
alter table public.bill_drafts drop constraint if exists bill_drafts_words_check;
alter table public.bill_drafts add constraint bill_drafts_words_check check (length(trim(words)) > 0 and length(words) <= 6000);
