-- Saving a budget runs this check as the signed-in user. Hosted projects may not let
-- users run new functions unless it is granted, and then no budget could be saved.
grant execute on function public.valid_budget_months(jsonb) to authenticated;
