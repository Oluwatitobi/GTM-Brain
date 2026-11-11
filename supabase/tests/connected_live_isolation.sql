-- Live role-simulation regression suite. Always rolls back; not an HTTP login test.
begin;
insert into auth.users(id,aud,role,email) values
('f0bb0000-0000-4000-8000-000000000001','authenticated','authenticated','gtm-isolation-a@example.invalid'),
('f0bb0000-0000-4000-8000-000000000002','authenticated','authenticated','gtm-isolation-b@example.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','f0bb0000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"f0bb0000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $test$
declare p jsonb; r bigint; n int;
begin
select count(*) into n from public.gtm_active_brains;
if n<>0 then raise exception 'A can read existing real accounts'; end if;
select count(*) into n from public.gtm_brains;
if n<>0 then raise exception 'A can read legacy records'; end if;
p:=jsonb_build_object('version',1,'accountOwnerId',auth.uid()::text,'workspaceId','synthetic-a','companies',jsonb_build_array(jsonb_build_object('name','SYNTHETIC A')));
select public.save_active_gtm_brain(p,0) into r;
if r<>1 then raise exception 'A creation failed'; end if;
select public.save_active_gtm_brain(p,1) into r;
if r<>2 then raise exception 'A save failed'; end if;
select count(*) into n from public.gtm_active_brains where payload->>'workspaceId'='synthetic-a' and revision=2;
if n<>1 then raise exception 'A reload failed'; end if;
begin
perform public.save_active_gtm_brain(p,1);
raise exception 'Stale revision accepted';
exception when serialization_failure then null; end;
begin
perform public.save_active_gtm_brain(jsonb_set(p,'{accountOwnerId}',to_jsonb('f0bb0000-0000-4000-8000-000000000002'::text)),0);
raise exception 'Forged RPC accepted';
exception when insufficient_privilege then null; end;
end $test$;
select set_config('request.jwt.claim.sub','f0bb0000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"f0bb0000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $test$
declare p jsonb; n int;
begin
select count(*) into n from public.gtm_active_brains;
if n<>0 then raise exception 'B can read A or real accounts'; end if;
update public.gtm_active_brains set revision=revision+1 where user_id='f0bb0000-0000-4000-8000-000000000001';
get diagnostics n=row_count;
if n<>0 then raise exception 'B updated A'; end if;
begin
insert into public.gtm_active_brains(user_id,payload) values('f0bb0000-0000-4000-8000-000000000001','{"accountOwnerId":"f0bb0000-0000-4000-8000-000000000001","workspaceId":"forged"}');
raise exception 'Forged direct insert accepted';
exception when insufficient_privilege then null; end;
p:=jsonb_build_object('version',1,'accountOwnerId',auth.uid()::text,'workspaceId','synthetic-b','companies',jsonb_build_array(jsonb_build_object('name','SYNTHETIC B')));
perform public.save_active_gtm_brain(p,0);
select count(*) into n from public.gtm_active_brains;
if n<>1 then raise exception 'B unfiltered read not isolated'; end if;
end $test$;
reset role;
do $test$
declare q record; n int;
begin
for q in select user_id from privacy_incident.account_quarantine loop
perform set_config('request.jwt.claim.sub',q.user_id::text,true);
perform set_config('request.jwt.claims',jsonb_build_object('sub',q.user_id::text,'role','authenticated')::text,true);
execute 'set local role authenticated';
select count(*) into n from public.gtm_active_brains;
if n<>0 then raise exception 'Quarantined account can read active data'; end if;
select count(*) into n from public.gtm_brains;
if n<>0 then raise exception 'Quarantined account can read legacy data'; end if;
execute 'reset role';
end loop;
end $test$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{}',true);
do $test$
begin
begin perform 1 from public.gtm_active_brains limit 1; raise exception 'Anonymous table access allowed';
exception when insufficient_privilege then null; end;
begin perform public.get_active_gtm_brain_state(); raise exception 'Anonymous RPC access allowed';
exception when insufficient_privilege then null; end;
end $test$;
reset role;
select 'PASS: own creation/save/reload, cross-account read/update/insert/RPC denial, stale revisions, quarantine and anonymous denial' as verification;
rollback;
