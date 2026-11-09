-- New active storage; never move, relabel or overwrite quarantined gtm_brains.
begin;
create table public.gtm_active_brains (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint active_payload_owner check (payload->>'accountOwnerId' is not null and payload->>'accountOwnerId'=user_id::text),
  constraint active_workspace_id check (payload->'workspaceId' is not null and jsonb_typeof(payload->'workspaceId')='string' and length(payload->>'workspaceId')>0)
);
alter table public.gtm_active_brains enable row level security;
alter table public.gtm_active_brains force row level security;
revoke all on public.gtm_active_brains from public,anon,authenticated;
grant select,insert,update on public.gtm_active_brains to authenticated;
create policy active_select_own on public.gtm_active_brains for select to authenticated using ((select auth.uid())=user_id);
create policy active_insert_own on public.gtm_active_brains for insert to authenticated with check ((select auth.uid())=user_id);
create policy active_update_own on public.gtm_active_brains for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy active_account_boundary on public.gtm_active_brains as restrictive for all to public
using ((select auth.uid())=user_id and payload->>'accountOwnerId'=(select auth.uid())::text)
with check ((select auth.uid())=user_id and payload->>'accountOwnerId'=(select auth.uid())::text);

create or replace function public.get_active_gtm_brain_state()
returns text language sql stable security definer set search_path='' as $$
select case when auth.uid() is null then 'signed_out'
when exists(select 1 from public.gtm_active_brains where user_id=auth.uid()) then 'ready'
when exists(select 1 from public.gtm_brains where user_id=auth.uid()) then 'ownership_review'
else 'empty' end
$$;
revoke all on function public.get_active_gtm_brain_state() from public,anon;
grant execute on function public.get_active_gtm_brain_state() to authenticated;

create or replace function public.save_active_gtm_brain(p_payload jsonb,p_expected_revision bigint)
returns bigint language plpgsql security invoker set search_path='' as $$
declare v_revision bigint;
begin
if auth.uid() is null then raise exception 'Sign in required' using errcode='28000'; end if;
if p_payload->>'accountOwnerId' is distinct from auth.uid()::text then raise exception 'Workspace ownership mismatch' using errcode='42501'; end if;
if jsonb_typeof(p_payload) is distinct from 'object' or p_payload->>'version' is distinct from '1'
 or jsonb_typeof(p_payload->'companies') is distinct from 'array'
 or jsonb_typeof(p_payload->'workspaceId') is distinct from 'string'
 or length(p_payload->>'workspaceId')=0 then raise exception 'Invalid active workspace' using errcode='22023'; end if;
if jsonb_array_length(p_payload->'companies')<1 or p_expected_revision is null or p_expected_revision<0 then raise exception 'Invalid active workspace revision' using errcode='22023'; end if;
if p_expected_revision=0 then
 if public.get_active_gtm_brain_state()<>'empty' then raise exception 'Existing workspace requires review or reload' using errcode='42501'; end if;
 insert into public.gtm_active_brains(user_id,payload,revision) values(auth.uid(),p_payload,1) on conflict(user_id) do nothing returning revision into v_revision;
else
 update public.gtm_active_brains set payload=p_payload,revision=revision+1,updated_at=now()
 where user_id=auth.uid() and revision=p_expected_revision and payload->>'workspaceId'=p_payload->>'workspaceId' returning revision into v_revision;
end if;
if v_revision is null then raise exception 'Cloud context changed. Load the cloud version before saving.' using errcode='40001'; end if;
return v_revision;
end $$;
revoke all on function public.save_active_gtm_brain(jsonb,bigint) from public,anon;
grant execute on function public.save_active_gtm_brain(jsonb,bigint) to authenticated;
commit;
