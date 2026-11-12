-- research_runs.error stores internal error detail for operators. Signed-in users may keep reading their own runs
-- but not that column (the agent_runs table is created without it).
begin;
revoke select on public.research_runs from authenticated;
grant select (id, user_id, domain, status, created_at, finished_at) on public.research_runs to authenticated;
commit;
