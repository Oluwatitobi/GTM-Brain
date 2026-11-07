-- Research runs: one row per company-research request, used to cap spend per user.
-- The research-company Edge Function calls paid APIs (Firecrawl, Anthropic, optionally treg),
-- and sign-ups are open, so every run is claimed atomically against a per-user daily limit.
create table if not exists public.research_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  domain text not null,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists research_runs_user_created_idx on public.research_runs (user_id, created_at desc);

alter table public.research_runs enable row level security;
revoke all on public.research_runs from anon, authenticated;
grant select on public.research_runs to authenticated;
create policy research_runs_select_own on public.research_runs
  for select to authenticated using ((select auth.uid()) = user_id);

-- Claims one run for p_user if they are under p_limit runs in the last 24 hours.
-- Returns the new run id, or null when the limit is reached. The advisory lock makes
-- concurrent requests from the same user count correctly. Only the service role may call it.
create or replace function public.claim_research_run(p_user uuid, p_domain text, p_limit integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  select count(*) into v_count from public.research_runs
    where user_id = p_user and created_at > now() - interval '24 hours';
  if v_count >= p_limit then
    return null;
  end if;
  insert into public.research_runs (user_id, domain) values (p_user, p_domain) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.claim_research_run(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_research_run(uuid, text, integer) to service_role;
