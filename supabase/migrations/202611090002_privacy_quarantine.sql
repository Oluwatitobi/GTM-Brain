-- Live-reviewed hardening. Legacy payloads remain preserved pending evidence.
begin;
lock table public.gtm_brains in share row exclusive mode;
alter table public.gtm_brains enable row level security;
alter table public.gtm_brains force row level security;
revoke all on public.gtm_brains from public, anon, authenticated;
grant select, insert, update on public.gtm_brains to authenticated;
drop policy if exists gtm_brains_account_boundary on public.gtm_brains;
create policy gtm_brains_account_boundary on public.gtm_brains
  as restrictive for all to public
  using ((select auth.uid()) = user_id and payload ->> 'accountOwnerId' = (select auth.uid())::text)
  with check ((select auth.uid()) = user_id and payload ->> 'accountOwnerId' = (select auth.uid())::text);

create or replace function public.save_gtm_brain(p_payload jsonb, p_expected_revision bigint)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare v_revision bigint;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode='28000'; end if;
  if p_payload ->> 'accountOwnerId' is distinct from auth.uid()::text then
    raise exception 'Workspace ownership mismatch' using errcode='42501';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
     or p_payload ->> 'version' is distinct from '1'
     or jsonb_typeof(p_payload -> 'companies') is distinct from 'array' then
    raise exception 'Invalid GTM brain payload' using errcode='22023';
  end if;
  if jsonb_array_length(p_payload -> 'companies') < 1
     or p_expected_revision is null or p_expected_revision < 0 then
    raise exception 'Invalid GTM brain payload or revision' using errcode='22023';
  end if;
  if p_expected_revision=0 then
    insert into public.gtm_brains(user_id,payload,revision)
    values(auth.uid(),p_payload,1) on conflict(user_id) do nothing returning revision into v_revision;
  else
    update public.gtm_brains set payload=p_payload,revision=revision+1,updated_at=now()
    where user_id=auth.uid() and revision=p_expected_revision returning revision into v_revision;
  end if;
  if v_revision is null then
    raise exception 'Cloud context changed. Load the cloud version before saving.' using errcode='40001';
  end if;
  return v_revision;
end $$;
revoke all on function public.save_gtm_brain(jsonb,bigint) from public,anon;
grant execute on function public.save_gtm_brain(jsonb,bigint) to authenticated;

-- Deliberately exposes only the caller's state, never a payload or arbitrary ID.
-- Needed because quarantined rows are invisible under RLS and must not look new.
create or replace function public.get_gtm_brain_state()
returns text language sql stable security definer set search_path='' as $$
  select case
    when auth.uid() is null then 'signed_out'
    when not exists(select 1 from public.gtm_brains where user_id=auth.uid()) then 'empty'
    when exists(select 1 from public.gtm_brains where user_id=auth.uid()
                and payload->>'accountOwnerId'=auth.uid()::text) then 'ready'
    else 'ownership_review' end
$$;
revoke all on function public.get_gtm_brain_state() from public,anon;
grant execute on function public.get_gtm_brain_state() to authenticated;
commit;
