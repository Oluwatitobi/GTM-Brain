-- A run that fails (a bad key, an upstream outage, a bug on our side) should not use up the person's daily quota.
-- Counting rules for claim_research_run and claim_agent_run, over the last 24 hours:
--   * runs that are running or succeeded count against p_limit, exactly as before;
--   * failed runs do not, but every attempt (failed or not) still counts against 3 x p_limit, so a failure loop
--     cannot keep spending on the paid APIs without bound.
-- Only the service role may call these functions, as before.
begin;

create or replace function public.claim_research_run(p_user uuid, p_domain text, p_limit integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_used integer;
  v_all integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  select count(*) filter (where status <> 'failed'), count(*) into v_used, v_all from public.research_runs
    where user_id = p_user and created_at > now() - interval '24 hours';
  if v_used >= p_limit or v_all >= p_limit * 3 then
    return null;
  end if;
  insert into public.research_runs (user_id, domain) values (p_user, p_domain) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.claim_research_run(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_research_run(uuid, text, integer) to service_role;

create or replace function public.claim_agent_run(p_user uuid, p_action text, p_limit integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_used integer;
  v_all integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 2));
  select count(*) filter (where status <> 'failed'), count(*) into v_used, v_all from public.agent_runs
    where user_id = p_user and created_at > now() - interval '24 hours';
  if v_used >= p_limit or v_all >= p_limit * 3 then
    return null;
  end if;
  insert into public.agent_runs (user_id, action) values (p_user, p_action) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.claim_agent_run(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_agent_run(uuid, text, integer) to service_role;

commit;
