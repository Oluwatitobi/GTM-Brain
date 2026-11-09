-- Restrictive guard against broader permissive dashboard policies.
-- Does not delete, relabel, or automatically trust existing records.
begin;
alter table public.gtm_brains enable row level security;
alter table public.gtm_brains force row level security;
revoke all on public.gtm_brains from anon;
drop policy if exists gtm_brains_account_boundary on public.gtm_brains;
create policy gtm_brains_account_boundary on public.gtm_brains
  as restrictive for all to public
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and payload ->> 'accountOwnerId' = (select auth.uid())::text
  );
commit;
