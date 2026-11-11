// Supabase Edge Function: a read-only MCP server for the signed-in user's GTM Brain.
// Clients (Claude Code, Cursor, Codex, any MCP-capable agent or HTTP tool) call POST with
//   Authorization: Bearer gtmb_<64 hex>     a personal access token the user creates in the app.
// DEPLOY WITH --no-verify-jwt: callers send this token, not a Supabase JWT, so the gateway must not check one.
// The function does its own authentication: the token is hashed, looked up with resolve_mcp_token, and only
// that user's active brain is read (read_active_brain_for_mcp). Nothing here can write.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { TOKEN_RE, bearerToken, handleBody, sha256Hex } from './lib.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-session-id',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const MAX_BODY_BYTES = 64 * 1024;

const reply = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...CORS, ...(body === null ? {} : { 'Content-Type': 'application/json' }), ...extra } });
const unauthorized = () => reply(401, { error: 'Invalid or missing access token.' }, { 'WWW-Authenticate': 'Bearer realm="gtm-brain"' });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  // This server has no server-initiated stream and no sessions, so GET and DELETE are not supported.
  if (req.method !== 'POST') return reply(405, { error: 'Use POST.' }, { Allow: 'POST, OPTIONS' });

  // 1. Authenticate before reading anything else.
  const token = bearerToken(req.headers.get('Authorization'));
  if (!token || !TOKEN_RE.test(token)) return unauthorized();
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userId, error } = await admin.rpc('resolve_mcp_token', { p_token_hash: await sha256Hex(token) });
  if (error) { console.error('brain-mcp token lookup failed', error.message); return reply(500, { error: 'Server error.' }); }
  if (!userId) return unauthorized();

  // 2. Read and parse the JSON-RPC body, with a size cap.
  const declared = Number(req.headers.get('Content-Length') ?? 0);
  if (declared > MAX_BODY_BYTES) return reply(413, { error: 'Request too large.' });
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return reply(413, { error: 'Request too large.' });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } }); }

  // 3. Handle it. The brain is loaded lazily, only for tool calls, and only for the user the token belongs to.
  let cached: Promise<unknown> | null = null;
  const loadBrain = () => (cached ??= (async () => {
    const { data, error: e } = await admin.rpc('read_active_brain_for_mcp', { p_user: userId });
    if (e) throw new Error('brain read failed: ' + e.message);
    return data ?? null;
  })());
  const result = await handleBody(body, loadBrain);
  return result === null ? reply(202, null) : reply(200, result);
});
