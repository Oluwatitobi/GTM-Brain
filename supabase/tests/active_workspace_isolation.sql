begin;
insert into auth.users(id,aud,role) values ('10000000-0000-4000-8000-000000000001','authenticated','authenticated'),('10000000-0000-4000-8000-000000000002','authenticated','authenticated'),('10000000-0000-4000-8000-000000000003','authenticated','authenticated');
insert into public.gtm_active_brains(user_id,payload) values
('10000000-0000-4000-8000-000000000001','{"version":1,"accountOwnerId":"10000000-0000-4000-8000-000000000001","workspaceId":"10000000-0000-4000-8000-000000000001","selected":"synthetic-a","companies":[{"id":"synthetic-a","name":"My company","website":"","offer":"","icp":"","positioning":"","proof":"","voice":"","competitors":"","knowledge":[],"prospects":[],"drafts":[],"activity":[]}]}'),
('10000000-0000-4000-8000-000000000002','{"version":1,"accountOwnerId":"10000000-0000-4000-8000-000000000002","workspaceId":"10000000-0000-4000-8000-000000000002","selected":"synthetic-b","companies":[{"id":"synthetic-b","name":"My company","website":"","offer":"","icp":"","positioning":"","proof":"","voice":"","competitors":"","knowledge":[],"prospects":[],"drafts":[],"activity":[]}]}');
insert into public.gtm_brains(user_id,payload) values
('10000000-0000-4000-8000-000000000003','{"version":1,"companies":[{"id":"synthetic-legacy","name":"SYNTHETIC LEGACY"}]}');
set local role authenticated;
do $$
declare me uuid; other_id uuid; n int; r bigint; rejected boolean; p jsonb;
begin
foreach me in array array['10000000-0000-4000-8000-000000000001'::uuid,'10000000-0000-4000-8000-000000000002'::uuid] loop
other_id := case when me='10000000-0000-4000-8000-000000000001' then '10000000-0000-4000-8000-000000000002'::uuid else '10000000-0000-4000-8000-000000000001'::uuid end;
perform set_config('request.jwt.claim.sub',me::text,true);
perform set_config('request.jwt.claims',jsonb_build_object('sub',me,'role','authenticated')::text,true);
if auth.uid() is distinct from me then raise exception 'Test identity setup failed'; end if;
select count(*) into n from public.gtm_active_brains;
if n<>1 then raise exception 'Unfiltered select isolation failed'; end if;
select count(*) into n from public.gtm_active_brains where user_id=other_id;
if n<>0 then raise exception 'Targeted read isolation failed'; end if;
update public.gtm_active_brains set revision=99 where user_id=other_id;
get diagnostics n=row_count;
if n<>0 then raise exception 'Cross-account update failed'; end if;
p:=jsonb_build_object('version',1,'accountOwnerId',me,'workspaceId',me,'companies',jsonb_build_array(jsonb_build_object('name','SYNTHETIC')));
rejected:=false;
begin update public.gtm_active_brains set user_id=other_id where user_id=me; exception when insufficient_privilege then rejected:=true; end;
if not rejected then raise exception 'Account reassignment accepted'; end if;
rejected:=false;
begin update public.gtm_active_brains set payload=p-'accountOwnerId' where user_id=me; exception when insufficient_privilege then rejected:=true; end;
if not rejected then raise exception 'Unmarked direct save accepted'; end if;
rejected:=false;
begin perform public.save_active_gtm_brain(jsonb_set(p,'{accountOwnerId}',to_jsonb(other_id::text)),1); exception when insufficient_privilege then rejected:=true; end;
if not rejected then raise exception 'Forged RPC accepted'; end if;
rejected:=false;
begin perform public.save_active_gtm_brain(p-'accountOwnerId',1); exception when insufficient_privilege then rejected:=true; end;
if not rejected then raise exception 'Unmarked RPC accepted'; end if;
select public.save_active_gtm_brain(p,1) into r;
if r<>2 then raise exception 'CAS increment failed'; end if;
rejected:=false;
begin perform public.save_active_gtm_brain(p,1); exception when serialization_failure then rejected:=true; end;
if not rejected then raise exception 'Stale revision accepted'; end if;
rejected:=false;
begin perform public.save_active_gtm_brain(jsonb_set(p,'{workspaceId}',to_jsonb('old-generation'::text)),2); exception when serialization_failure then rejected:=true; end;
if not rejected then raise exception 'Old-generation RPC accepted'; end if;
if public.get_active_gtm_brain_state()<>'ready' then raise exception 'Ready state failed'; end if;
end loop;
perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000003',true);
perform set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select count(*) into n from public.gtm_active_brains;
if n<>0 or public.get_active_gtm_brain_state()<>'ownership_review' then raise exception 'Legacy quarantine failed'; end if;
p:='{"version":1,"accountOwnerId":"10000000-0000-4000-8000-000000000003","workspaceId":"fresh-for-quarantined","selected":"synthetic-c","companies":[{"id":"synthetic-c","name":"My company","website":"","offer":"","icp":"","positioning":"","proof":"","voice":"","competitors":"","knowledge":[],"prospects":[],"drafts":[],"activity":[]}]}'::jsonb;
select public.save_active_gtm_brain(p,0) into r;
if r<>1 then raise exception 'Quarantined account could not start fresh'; end if;
select public.save_active_gtm_brain(p,1) into r;
if r<>2 then raise exception 'Fresh account could not save'; end if;
select count(*) into n from public.gtm_active_brains where user_id=auth.uid() and revision=2 and payload->>'workspaceId'='fresh-for-quarantined';
if n<>1 then raise exception 'Fresh account could not reload'; end if;
if public.get_active_gtm_brain_state()<>'ready' then raise exception 'Fresh state did not update'; end if;
perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
perform set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
select count(*) into n from public.gtm_active_brains where user_id='10000000-0000-4000-8000-000000000003';
if n<>0 then raise exception 'Another account could read new fresh workspace'; end if;
if has_table_privilege('authenticated','public.gtm_active_brains','TRUNCATE') or has_table_privilege('authenticated','public.gtm_active_brains','DELETE') then raise exception 'Excess privileges remain'; end if;
end $$;
reset role;
rollback;
select 'PASS: two synthetic SQL identities; all test data rolled back; no HTTP authentication tested' as isolation_result;
