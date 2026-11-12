-- Synthetic checks: failed research and agent runs do not use up the daily quota, but attempts stay bounded. Rolled back.
-- Run after all migrations, as a superuser: psql -v ON_ERROR_STOP=1 -f supabase/tests/failed_runs_limit.sql
begin;
insert into auth.users(id,aud,role) values
 ('41000000-0000-4000-8000-00000000000a','authenticated','authenticated'),
 ('41000000-0000-4000-8000-00000000000b','authenticated','authenticated');
do $$
declare
  a uuid := '41000000-0000-4000-8000-00000000000a'; b uuid := '41000000-0000-4000-8000-00000000000b';
  id1 uuid; n int; rejected boolean;
begin
  -- ===== Research: the limit is 2 =====
  set local role service_role;
  id1 := public.claim_research_run(a, 'x.test', 2);
  if id1 is null or public.claim_research_run(a, 'y.test', 2) is null then raise exception 'The first two runs should be allowed'; end if;
  if public.claim_research_run(a, 'z.test', 2) is not null then raise exception 'A third running run exceeded the limit of 2'; end if;
  reset role;
  update public.research_runs set status = 'failed', error = 'boom' where user_id = a;   -- both fail
  set local role service_role;
  if public.claim_research_run(a, 'z.test', 2) is null then raise exception 'Failed runs still used up the quota'; end if;
  if public.claim_research_run(a, 'z.test', 2) is null then raise exception 'A second new run should be allowed after two failures'; end if;
  if public.claim_research_run(a, 'z.test', 2) is not null then raise exception 'Two running runs plus failures exceeded the limit of 2 live runs'; end if;
  reset role;
  -- a succeeded run counts like a running one
  update public.research_runs set status = 'succeeded' where user_id = a and status = 'running';
  set local role service_role;
  if public.claim_research_run(a, 'w.test', 2) is not null then raise exception 'Succeeded runs must count against the limit'; end if;
  reset role;

  -- ===== Attempts stay bounded: failures cannot be retried forever (3 x the limit) =====
  for i in 1..5 loop
    insert into public.research_runs(user_id, domain, status) values (b, 'f' || i, 'failed');
  end loop;
  set local role service_role;
  if public.claim_research_run(b, 'g.test', 2) is null then raise exception 'Five failures (under 3 x 2 = 6 attempts) should still allow a run'; end if;
  reset role;
  update public.research_runs set status = 'failed' where user_id = b and domain = 'g.test';   -- six failed attempts now
  set local role service_role;
  if public.claim_research_run(b, 'h.test', 2) is not null then raise exception 'Six attempts must reach the ceiling even though all failed'; end if;
  reset role;
  -- attempts older than 24 hours stop counting
  update public.research_runs set created_at = now() - interval '25 hours' where user_id = b;
  set local role service_role;
  if public.claim_research_run(b, 'h.test', 2) is null then raise exception 'Old failed attempts still counted'; end if;
  reset role;

  -- ===== Agents: the same rules =====
  set local role service_role;
  if public.claim_agent_run(a, 'sequence', 2) is null or public.claim_agent_run(a, 'call_prep', 2) is null then raise exception 'The first two agent runs should be allowed'; end if;
  if public.claim_agent_run(a, 'sequence', 2) is not null then raise exception 'A third agent run exceeded the limit of 2'; end if;
  reset role;
  update public.agent_runs set status = 'failed', error = 'boom' where user_id = a;
  set local role service_role;
  if public.claim_agent_run(a, 'sequence', 2) is null then raise exception 'Failed agent runs still used up the quota'; end if;
  for i in 1..4 loop
    reset role; update public.agent_runs set status = 'failed' where user_id = a;
    set local role service_role; perform public.claim_agent_run(a, 'sequence', 2);
  end loop;
  reset role; update public.agent_runs set status = 'failed' where user_id = a;
  select count(*) into n from public.agent_runs where user_id = a;
  set local role service_role;
  if n >= 6 and public.claim_agent_run(a, 'sequence', 2) is not null then raise exception 'Agent attempts passed the ceiling of 6 (had %)', n; end if;
  reset role;

  -- ===== Still service role only =====
  set local role authenticated;
  rejected := false; begin perform public.claim_research_run(a, 'x', 1000000); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Signed-in user can call claim_research_run'; end if;
  rejected := false; begin perform public.claim_agent_run(a, 'sequence', 1000000); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Signed-in user can call claim_agent_run'; end if;
  reset role;
  set local role anon;
  rejected := false; begin perform public.claim_research_run(a, 'x', 1000000); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'anon can call claim_research_run'; end if;
  reset role;
end $$;
rollback;
select 'PASS: failed runs do not use up the daily quota, every attempt is still bounded at 3 x the limit, and only the service role can claim; all test data rolled back' as failed_runs_result;
