-- Agent runs: one row per call to the brain-agents Edge Function (qualify, sequence, call prep), used to cap spend per user.
-- Each run calls a paid model, and sign-ups are open, so every run is claimed atomically against a per-user daily limit.
begin;
create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('qualify_company', 'sequence', 'call_prep', 'generate_icp_cell', 'analyze_transcript')),
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index agent_runs_user_created_idx on public.agent_runs (user_id, created_at desc);

alter table public.agent_runs enable row level security;
revoke all on public.agent_runs from public, anon, authenticated;
-- The error column holds internal detail for operators, so signed-in users can read everything except it.
grant select (id, user_id, action, status, created_at, finished_at) on public.agent_runs to authenticated;
create policy agent_runs_select_own on public.agent_runs
  for select to authenticated using ((select auth.uid()) = user_id);

-- Claims one run for p_user if they are under p_limit runs in the last 24 hours. Returns the run id, or null at the limit.
-- The advisory lock makes concurrent requests from one user count correctly. Only the service role may call it.
create or replace function public.claim_agent_run(p_user uuid, p_action text, p_limit integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 2));
  select count(*) into v_count from public.agent_runs
    where user_id = p_user and created_at > now() - interval '24 hours';
  if v_count >= p_limit then
    return null;
  end if;
  insert into public.agent_runs (user_id, action) values (p_user, p_action) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.claim_agent_run(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_agent_run(uuid, text, integer) to service_role;
commit;
