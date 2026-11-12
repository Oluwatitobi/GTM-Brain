-- Synthetic checks for agent_runs and claim_agent_run. Everything is rolled back.
-- Run after all migrations, as a superuser: psql -v ON_ERROR_STOP=1 -f supabase/tests/agent_runs_limit.sql
begin;
insert into auth.users(id,aud,role) values
 ('40000000-0000-4000-8000-00000000000a','authenticated','authenticated'),
 ('40000000-0000-4000-8000-00000000000b','authenticated','authenticated');
do $$
declare
  a uuid := '40000000-0000-4000-8000-00000000000a'; b uuid := '40000000-0000-4000-8000-00000000000b';
  id1 uuid; n int; rejected boolean;
begin
  -- ===== Service role: the limit is per user, per 24 hours =====
  set local role service_role;
  for i in 1..3 loop
    if public.claim_agent_run(a, 'sequence', 3) is null then raise exception 'Run % should be allowed', i; end if;
  end loop;
  if public.claim_agent_run(a, 'sequence', 3) is not null then raise exception 'A fourth run exceeded the limit of 3'; end if;
  if public.claim_agent_run(a, 'call_prep', 3) is not null then raise exception 'The limit must count every action together'; end if;
  id1 := public.claim_agent_run(b, 'qualify_company', 3);
  if id1 is null then raise exception 'User B was blocked by user A''s runs'; end if;
  reset role;
  -- runs older than 24 hours stop counting
  update public.agent_runs set created_at = now() - interval '25 hours' where user_id = a;
  set local role service_role;
  if public.claim_agent_run(a, 'sequence', 3) is null then raise exception 'Old runs still counted'; end if;
  reset role;
  -- unknown actions are refused by the table constraint
  rejected := false;
  begin insert into public.agent_runs(user_id, action) values (a, 'delete_everything'); exception when check_violation then rejected := true; end;
  if not rejected then raise exception 'Unknown action accepted'; end if;

  -- ===== Signed-in users: read only their own runs, write nothing, cannot call the claim function =====
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.agent_runs; if n <> 1 then raise exception 'B should see exactly their 1 run, saw %', n; end if;
  rejected := false; begin insert into public.agent_runs(user_id, action) values (b, 'sequence'); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct insert accepted'; end if;
  perform id, user_id, action, status, created_at, finished_at from public.agent_runs;
  rejected := false; begin perform error from public.agent_runs; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Signed-in users can read internal error text in agent_runs'; end if;
  rejected := false; begin perform error from public.research_runs; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Signed-in users can read internal error text in research_runs'; end if;
  perform id, status, domain from public.research_runs;
  rejected := false; begin delete from public.agent_runs; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct delete accepted'; end if;
  rejected := false; begin update public.agent_runs set status = 'failed'; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct update accepted'; end if;
  rejected := false; begin perform public.claim_agent_run(b, 'sequence', 1000000); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Signed-in user can call claim_agent_run'; end if;
  reset role;

  -- ===== Anonymous =====
  set local role anon;
  rejected := false; begin perform id from public.agent_runs; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'anon can read agent_runs'; end if;
  rejected := false; begin perform public.claim_agent_run(a, 'sequence', 1000000); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'anon can call claim_agent_run'; end if;
  reset role;
end $$;
rollback;
select 'PASS: agent run limit is per user and per 24 hours, counts all actions, and only the service role can claim; all test data rolled back' as agent_runs_result;
