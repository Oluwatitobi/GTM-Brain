-- One private GTM brain per authenticated user. Company workspaces live in payload.
create table if not exists public.gtm_brains (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
alter table public.gtm_brains enable row level security;
revoke all on public.gtm_brains from anon;
grant select, insert, update on public.gtm_brains to authenticated;
create policy gtm_brains_select_own on public.gtm_brains
  for select to authenticated using ((select auth.uid()) = user_id);
create policy gtm_brains_insert_own on public.gtm_brains
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy gtm_brains_update_own on public.gtm_brains
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Compare-and-swap prevents stale devices from silently overwriting newer data.
create or replace function public.save_gtm_brain(p_payload jsonb, p_expected_revision bigint)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare v_revision bigint;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '28000'; end if;
  if jsonb_typeof(p_payload) is distinct from 'object'
     or p_payload ->> 'version' is distinct from '1'
     or jsonb_typeof(p_payload -> 'companies') is distinct from 'array'
     or jsonb_array_length(p_payload -> 'companies') < 1 then
    raise exception 'Invalid GTM brain payload' using errcode = '22023';
  end if;
  if p_expected_revision = 0 then
    insert into public.gtm_brains(user_id, payload, revision)
    values (auth.uid(), p_payload, 1)
    on conflict (user_id) do nothing
    returning revision into v_revision;
  else
    update public.gtm_brains
    set payload = p_payload, revision = revision + 1, updated_at = now()
    where user_id = auth.uid() and revision = p_expected_revision
    returning revision into v_revision;
  end if;
  if v_revision is null then
    raise exception 'Cloud context changed. Load the cloud version before saving.' using errcode = '40001';
  end if;
  return v_revision;
end $$;
revoke all on function public.save_gtm_brain(jsonb, bigint) from public, anon;
grant execute on function public.save_gtm_brain(jsonb, bigint) to authenticated;
