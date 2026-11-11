-- Explicit empty-workspace creation never reads, moves or changes historical payloads.
begin;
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
 if public.get_active_gtm_brain_state() not in ('empty','ownership_review') then raise exception 'Existing workspace requires review or reload' using errcode='42501'; end if;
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
