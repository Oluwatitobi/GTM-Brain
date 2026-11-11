-- Guard every creation path, including direct REST inserts.
-- Existing records and account quarantine are preserved.
create schema if not exists gtm_private;
revoke all on schema gtm_private from public, anon, authenticated;
create or replace function gtm_private.guard_active_brain_identity()
returns trigger language plpgsql security invoker set search_path='' as $function$
declare c jsonb; expected_company jsonb;
begin
if tg_op='UPDATE' then
 if new.user_id is distinct from old.user_id
 or new.payload->>'accountOwnerId' is distinct from old.payload->>'accountOwnerId'
 or new.payload->>'workspaceId' is distinct from old.payload->>'workspaceId' then
  raise exception 'Workspace identity cannot be reassigned.' using errcode='42501';
 end if;
 return new;
end if;
if jsonb_typeof(new.payload->'companies') is distinct from 'array' then
 raise exception 'New workspaces must start empty.' using errcode='22023';
end if;
if jsonb_array_length(new.payload->'companies')<>1 then
 raise exception 'New workspaces must start with one empty company.' using errcode='22023';
end if;
c:=new.payload->'companies'->0;
expected_company:=jsonb_build_object(
'id',c->>'id','name','My company','website','','offer','','icp','',
'positioning','','proof','','voice',c->>'voice','competitors','',
'knowledge','[]'::jsonb,'prospects','[]'::jsonb,'drafts','[]'::jsonb,'activity','[]'::jsonb);
if new.revision is distinct from 1
 or new.payload->>'version' is distinct from '1'
 or jsonb_typeof(new.payload->'selected') is distinct from 'string'
 or new.payload->>'selected' is distinct from c->>'id'
 or jsonb_typeof(c->'id') is distinct from 'string'
 or coalesce(length(c->>'id'),0)=0
 or coalesce(c->>'voice','INVALID') not in ('','Clear, direct, helpful. Avoid hype and unsupported claims.')
 or c is distinct from expected_company
 or new.payload-array['version','accountOwnerId','workspaceId','selected','companies'] is distinct from '{}'::jsonb
 then raise exception 'New workspaces must start empty. Saved company content cannot be used as starter data.' using errcode='22023';
end if;
return new;
end
$function$;
revoke all on function gtm_private.guard_active_brain_identity() from public,anon,authenticated;
create trigger guard_active_brain_identity
before insert or update on public.gtm_active_brains
for each row execute function gtm_private.guard_active_brain_identity();
