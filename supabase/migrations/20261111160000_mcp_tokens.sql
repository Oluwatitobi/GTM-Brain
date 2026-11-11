-- Personal access tokens for the read-only brain MCP server (supabase/functions/brain-mcp).
-- A token is shown to its owner once, when created. Only its SHA-256 hash is stored.
-- The MCP function resolves a token to a user and reads only that user's active brain.
begin;

create table public.mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix text not null check (char_length(token_prefix) between 4 and 16),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index mcp_tokens_active_user_idx on public.mcp_tokens (user_id) where revoked_at is null;

alter table public.mcp_tokens enable row level security;
revoke all on public.mcp_tokens from public, anon, authenticated;
-- Owners may list their own tokens. The hash column is not readable, and nothing can be written directly.
grant select (id, label, token_prefix, created_at, last_used_at, revoked_at) on public.mcp_tokens to authenticated;
create policy mcp_tokens_select_own on public.mcp_tokens
  for select to authenticated using ((select auth.uid()) = user_id);

-- Creates a token for the signed-in user and returns it once. At most 5 active tokens per user.
create or replace function public.create_mcp_token(p_label text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  v_token text;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '28000'; end if;
  if char_length(v_label) not between 1 and 60 then
    raise exception 'Name the token using 1 to 60 characters.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));
  if (select count(*) from public.mcp_tokens where user_id = auth.uid() and revoked_at is null) >= 5 then
    raise exception 'Revoke an existing token first (limit 5).' using errcode = '54000';
  end if;
  v_token := 'gtmb_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.mcp_tokens (user_id, label, token_hash, token_prefix)
    values (auth.uid(), v_label, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), left(v_token, 9))
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token, 'label', v_label);
end $$;

-- Revokes one of the signed-in user's own tokens. Returns false if there was nothing to revoke.
create or replace function public.revoke_mcp_token(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '28000'; end if;
  update public.mcp_tokens set revoked_at = now()
    where id = p_id and user_id = auth.uid() and revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count = 1;
end $$;

-- Service role only: maps a token hash to its owner (null if unknown or revoked) and records last use.
create or replace function public.resolve_mcp_token(p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  update public.mcp_tokens
    set last_used_at = case when last_used_at is null or last_used_at < now() - interval '1 minute' then now() else last_used_at end
    where token_hash = p_token_hash and revoked_at is null
    returning user_id into v_user;
  return v_user;
end $$;

-- Service role only: the user's active brain, with the same ownership rule as the table's own policy.
-- It never reads the quarantined legacy table.
create or replace function public.read_active_brain_for_mcp(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select payload from public.gtm_active_brains
  where user_id = p_user and payload ->> 'accountOwnerId' = p_user::text
$$;

revoke all on function public.create_mcp_token(text), public.revoke_mcp_token(uuid),
  public.resolve_mcp_token(text), public.read_active_brain_for_mcp(uuid) from public, anon, authenticated;
grant execute on function public.create_mcp_token(text), public.revoke_mcp_token(uuid) to authenticated;
grant execute on function public.resolve_mcp_token(text), public.read_active_brain_for_mcp(uuid) to service_role;

commit;
