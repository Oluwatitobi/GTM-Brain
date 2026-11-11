-- Live database role simulation. Always rolls back; not an HTTP login test.
begin;
insert into auth.users(id,aud,role,email) values
('f0cc0000-0000-4000-8000-000000000001','authenticated','authenticated','gtm-empty-a@example.invalid'),
('f0cc0000-0000-4000-8000-000000000002','authenticated','authenticated','gtm-empty-b@example.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','f0cc0000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"f0cc0000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $test$
declare p jsonb; c jsonb; bad jsonb; n int; r bigint;
begin
c:=jsonb_build_object('id','synthetic-company-a','name','My company','website','','offer','','icp','','positioning','','proof','','voice','Clear, direct, helpful. Avoid hype and unsupported claims.','competitors','','knowledge','[]'::jsonb,'prospects','[]'::jsonb,'drafts','[]'::jsonb,'activity','[]'::jsonb);
p:=jsonb_build_object('version',1,'accountOwnerId',auth.uid()::text,'workspaceId','synthetic-workspace-a','selected',c->>'id','companies',jsonb_build_array(c));
for bad in select value from jsonb_array_elements(jsonb_build_array(
jsonb_set(p,'{companies,0,name}','"Another private company"'),
jsonb_set(p,'{companies,0,offer}','"Synthetic private offer"'),
jsonb_set(p,'{companies,0,knowledge}','[{"title":"Private note","text":"SYNTHETIC"}]'),
jsonb_set(p,'{companies,0,prospects}','[{"name":"Private prospect"}]'),
jsonb_set(p,'{companies,0,drafts}','[{"body":"Private draft"}]'),
p||'{"unexpected":"synthetic private text"}'::jsonb,
jsonb_set(p,'{companies}',jsonb_build_array(c,c))
)) loop
begin
perform public.save_active_gtm_brain(bad,0);
raise exception 'Seeded creation accepted';
exception when invalid_parameter_value then null;
end;
end loop;
select public.save_active_gtm_brain(p,0) into r;
if r<>1 then raise exception 'Blank creation failed'; end if;
select count(*) into n from public.gtm_active_brains;
if n<>1 then raise exception 'A can read other accounts'; end if;
p:=jsonb_set(p,'{companies,0,offer}','"SYNTHETIC PRIVATE A"');
select public.save_active_gtm_brain(p,1) into r;
if r<>2 then raise exception 'Normal save regressed'; end if;
begin
update public.gtm_active_brains set payload=jsonb_set(payload,'{workspaceId}','"replacement"') where user_id=auth.uid();
raise exception 'Workspace reassignment accepted';
exception when insufficient_privilege then null; end;
begin perform public.save_active_gtm_brain(p,1); raise exception 'Stale save accepted';
exception when serialization_failure then null; end;
end $test$;
select set_config('request.jwt.claim.sub','f0cc0000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"f0cc0000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $test$
declare p jsonb; c jsonb; n int;
begin
select count(*) into n from public.gtm_active_brains;
if n<>0 then raise exception 'B can see A or real accounts'; end if;
update public.gtm_active_brains set revision=revision+1 where user_id='f0cc0000-0000-4000-8000-000000000001';
get diagnostics n=row_count;
if n<>0 then raise exception 'B changed A'; end if;
c:=jsonb_build_object('id','synthetic-company-b','name','My company','website','','offer','','icp','','positioning','','proof','','voice','','competitors','','knowledge','[]'::jsonb,'prospects','[]'::jsonb,'drafts','[]'::jsonb,'activity','[]'::jsonb);
p:=jsonb_build_object('version',1,'accountOwnerId',auth.uid()::text,'workspaceId','synthetic-workspace-b','selected',c->>'id','companies',jsonb_build_array(c));
begin
insert into public.gtm_active_brains(user_id,payload) values(auth.uid(),jsonb_set(p,'{companies,0,offer}','"SYNTHETIC copied offer"'));
raise exception 'Direct seeded insert accepted';
exception when invalid_parameter_value then null; end;
begin
perform public.save_active_gtm_brain(jsonb_set(p,'{accountOwnerId}',to_jsonb('f0cc0000-0000-4000-8000-000000000001'::text)),0);
raise exception 'Forged owner accepted';
exception when insufficient_privilege then null; end;
perform public.save_active_gtm_brain(p,0);
select count(*) into n from public.gtm_active_brains where payload=p;
if n<>1 then raise exception 'B blank creation/reload failed'; end if;
select count(*) into n from public.gtm_active_brains where payload::text like '%SYNTHETIC PRIVATE A%';
if n<>0 then raise exception 'Private A content leaked to B'; end if;
end $test$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{}',true);
do $test$
begin
begin perform 1 from public.gtm_active_brains; raise exception 'Anonymous access accepted';
exception when insufficient_privilege then null; end;
end $test$;
reset role;
select 'PASS: empty creation with default or blank voice, seeded RPC/direct insert rejection, normal save/reload, immutable workspace identity, A/B isolation, forged owner rejection, stale save rejection and anonymous denial' verification;
rollback;