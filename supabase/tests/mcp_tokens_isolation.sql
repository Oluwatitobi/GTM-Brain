-- Synthetic checks for the MCP token tables and functions. Everything is rolled back.
-- Run after all migrations, as a superuser, for example: psql -v ON_ERROR_STOP=1 -f supabase/tests/mcp_tokens_isolation.sql
begin;
insert into auth.users(id,aud,role) values
 ('20000000-0000-4000-8000-00000000000a','authenticated','authenticated'),
 ('20000000-0000-4000-8000-00000000000b','authenticated','authenticated'),
 ('20000000-0000-4000-8000-00000000000c','authenticated','authenticated');

-- Active brains for A and B. New workspaces must start empty, so insert the template and then add content.
insert into public.gtm_active_brains(user_id,payload)
select u, jsonb_build_object('version',1,'accountOwnerId',u,'workspaceId','ws-'||right(u::text,1),'selected','co-'||right(u::text,1),
  'companies',jsonb_build_array(jsonb_build_object('id','co-'||right(u::text,1),'name','My company','website','','offer','','icp','','positioning','','proof','',
  'voice','Clear, direct, helpful. Avoid hype and unsupported claims.','competitors','','knowledge','[]'::jsonb,'prospects','[]'::jsonb,'drafts','[]'::jsonb,'activity','[]'::jsonb)))
from unnest(array['20000000-0000-4000-8000-00000000000a'::uuid,'20000000-0000-4000-8000-00000000000b'::uuid]) u;
update public.gtm_active_brains set payload = jsonb_set(payload,'{companies,0,name}','"SYNTHETIC A"') where user_id='20000000-0000-4000-8000-00000000000a';
update public.gtm_active_brains set payload = jsonb_set(payload,'{companies,0,name}','"SYNTHETIC B"') where user_id='20000000-0000-4000-8000-00000000000b';

create temp table t_tokens(who text primary key, id uuid, token text);
grant all on t_tokens to public;

do $$
declare
  a uuid := '20000000-0000-4000-8000-00000000000a'; b uuid := '20000000-0000-4000-8000-00000000000b'; c uuid := '20000000-0000-4000-8000-00000000000c';
  r jsonb; n int; rejected boolean; tok text; tid uuid; got uuid; payload jsonb;
begin
  -- ===== As user A =====
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
  r := public.create_mcp_token('  Claude Code  ');
  tok := r->>'token'; tid := (r->>'id')::uuid;
  if tok !~ '^gtmb_[0-9a-f]{64}$' then raise exception 'Token format wrong: %', tok; end if;
  if r->>'label' <> 'Claude Code' then raise exception 'Label was not trimmed'; end if;
  insert into t_tokens values ('a', tid, tok);
  select count(*) into n from public.mcp_tokens; if n <> 1 then raise exception 'A should see exactly 1 token, saw %', n; end if;
  perform id, label, token_prefix, created_at, last_used_at, revoked_at from public.mcp_tokens;
  rejected := false; begin perform token_hash from public.mcp_tokens; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'The token hash column is readable by the owner'; end if;
  rejected := false; begin insert into public.mcp_tokens(user_id,label,token_hash,token_prefix) values (a,'x',repeat('0',64),'gtmb_0000'); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct insert accepted'; end if;
  rejected := false; begin update public.mcp_tokens set revoked_at = null where id = tid; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct update accepted'; end if;
  rejected := false; begin delete from public.mcp_tokens where id = tid; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'Direct delete accepted'; end if;
  rejected := false; begin perform public.create_mcp_token('   '); exception when invalid_parameter_value then rejected := true; end;
  if not rejected then raise exception 'Blank label accepted'; end if;
  rejected := false; begin perform public.create_mcp_token(repeat('x', 61)); exception when invalid_parameter_value then rejected := true; end;
  if not rejected then raise exception 'Over-long label accepted'; end if;
  -- limit of 5 active tokens
  for i in 2..5 loop perform public.create_mcp_token('t' || i); end loop;
  rejected := false; begin perform public.create_mcp_token('sixth'); exception when program_limit_exceeded then rejected := true; end;
  if not rejected then raise exception 'Sixth active token accepted'; end if;
  -- service-only functions are not callable by a signed-in user
  rejected := false; begin perform public.resolve_mcp_token(repeat('0', 64)); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'resolve_mcp_token callable by authenticated'; end if;
  rejected := false; begin perform public.read_active_brain_for_mcp(a); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'read_active_brain_for_mcp callable by authenticated'; end if;

  -- ===== As user B =====
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.mcp_tokens; if n <> 0 then raise exception 'B can see A''s tokens (%)', n; end if;
  -- The user_id column is not readable at all, so a targeted lookup is refused outright (or returns nothing).
  rejected := false; begin select count(*) into n from public.mcp_tokens where user_id = a; if n <> 0 then raise exception 'Targeted read of A''s tokens worked'; end if; exception when insufficient_privilege then rejected := true; end;
  if public.revoke_mcp_token(tid) then raise exception 'B revoked A''s token'; end if;
  r := public.create_mcp_token('Cursor');
  insert into t_tokens values ('b', (r->>'id')::uuid, r->>'token');

  -- ===== Signed out =====
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  rejected := false; begin perform public.create_mcp_token('anon'); exception when others then rejected := true; end;
  if not rejected then raise exception 'Signed-out user created a token'; end if;
  reset role;
  set local role anon;
  rejected := false; begin perform public.create_mcp_token('anon'); exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'anon can call create_mcp_token'; end if;
  rejected := false; begin perform id from public.mcp_tokens; exception when insufficient_privilege then rejected := true; end;
  if not rejected then raise exception 'anon can read mcp_tokens'; end if;
  reset role;

  -- ===== Storage: only the hash exists =====
  select token into tok from t_tokens where who = 'a';
  select count(*) into n from public.mcp_tokens where token_hash = tok; if n <> 0 then raise exception 'Raw token is stored'; end if;
  select count(*) into n from public.mcp_tokens where token_hash = encode(sha256(convert_to(tok,'UTF8')),'hex'); if n <> 1 then raise exception 'Hash of the token not found'; end if;

  -- ===== As the service role (what the Edge Function uses) =====
  set local role service_role;
  got := public.resolve_mcp_token(encode(sha256(convert_to((select token from t_tokens where who='a'),'UTF8')),'hex'));
  if got is distinct from a then raise exception 'A''s token did not resolve to A'; end if;
  got := public.resolve_mcp_token(encode(sha256(convert_to((select token from t_tokens where who='b'),'UTF8')),'hex'));
  if got is distinct from b then raise exception 'B''s token did not resolve to B'; end if;
  if public.resolve_mcp_token(repeat('0', 64)) is not null then raise exception 'Unknown hash resolved'; end if;
  if public.resolve_mcp_token('not a hash') is not null then raise exception 'Malformed hash resolved'; end if;
  payload := public.read_active_brain_for_mcp(a);
  if payload #>> '{companies,0,name}' <> 'SYNTHETIC A' then raise exception 'A''s brain read wrong: %', payload; end if;
  payload := public.read_active_brain_for_mcp(b);
  if payload #>> '{companies,0,name}' <> 'SYNTHETIC B' then raise exception 'B''s brain read wrong'; end if;
  if public.read_active_brain_for_mcp(c) is not null then raise exception 'A user with no brain returned data'; end if;
  reset role;
  select count(*) into n from public.mcp_tokens where user_id = a and last_used_at is not null; if n <> 1 then raise exception 'last_used_at not recorded'; end if;

  -- ===== Revocation =====
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
  if not public.revoke_mcp_token(tid) then raise exception 'A could not revoke own token'; end if;
  if public.revoke_mcp_token(tid) then raise exception 'Revoking twice reported success'; end if;
  reset role;
  set local role service_role;
  if public.resolve_mcp_token(encode(sha256(convert_to((select token from t_tokens where who='a'),'UTF8')),'hex')) is not null then
    raise exception 'A revoked token still resolves';
  end if;
  reset role;
  -- a revoked token frees a slot
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.create_mcp_token('replacement');
  reset role;
end $$;
rollback;
select 'PASS: synthetic SQL identities; tokens isolated, hash-only storage, service-only resolution, revocation; all test data rolled back' as mcp_tokens_result;
