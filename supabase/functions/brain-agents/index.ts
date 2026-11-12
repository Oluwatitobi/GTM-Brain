// Supabase Edge Function: grounded agents that use the signed-in user's own brain.
//   POST { action: "qualify_company" | "sequence" | "call_prep", prospectId, company?, tone?, goal?, emails?, sender?, research? }
//   POST { action: "analyze_transcript", transcript, label?, company? }   (proposes brain updates, each backed by a verified quote)
//   POST { action: "generate_icp_cell", segmentId, personaId, offeringIds?, goal?, company? }   (messaging for one persona in one segment)
// The caller signs in with their normal Supabase session. The function reads THAT user's saved brain on the server
// (read_active_brain_for_mcp), so it never trusts brain content sent from the browser, then asks Claude for a structured
// answer and keeps only claims that cite items that really exist in the brain.
// Secrets: ANTHROPIC_API_KEY (required); FIRECRAWL_API_KEY (optional, to read the prospect's website);
//          ANTHROPIC_MODEL (default claude-sonnet-5-5), AGENT_DAILY_LIMIT (default 40).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import {
  InputError, MAX_SITE_CHARS, describeFailure, SCHEMAS, SYSTEM_PROMPTS, buildBrainContext, buildUserPrompt, cellInputs, clip, finalize, focusText, normalizeDomain,
  parseModelJson, parseRequest, pickCompany, pickProspect, prospectText,
} from './lib.ts';

/** Shown with unexplained failures so it is clear which version of this function is deployed. */
const BUILD = 'agents-errors-2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Supabase ends a request at 150 s; everything runs against one deadline and Claude gets what is left.
const DEADLINE_MS = 130000;
const MAX_MODEL_MS = 90000;
const MIN_MODEL_MS = 20000;

async function readWebsite(site: string, key: string): Promise<string> {
  try {
    const { origin } = normalizeDomain(site);
    const res = await fetch('https://api.firecrawl.dev/v2/scrape', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: origin + '/', formats: ['markdown'], onlyMainContent: true, timeout: 20000 }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return '';
    const data = await res.json();
    return clip(String(data?.data?.markdown ?? '').trim(), MAX_SITE_CHARS);
  } catch (e) { console.warn('website read skipped', (e as Error).message); return ''; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });

  const startedAt = Date.now();
  let runId: string | null = null;
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!anthropicKey) { console.error('ANTHROPIC_API_KEY is not set'); return json(500, { error: 'Agents are not set up on the server yet.' }); }

    // Only a signed-in user may spend money. The gateway also accepts the public anon key, so check the user.
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data, error } = jwt ? await admin.auth.getUser(jwt) : { data: null, error: new Error('missing token') };
    if (error || !data?.user) return json(401, { error: 'Sign in to use agents.' });
    const userId = data.user.id;

    let body: unknown;
    try { body = await req.json(); } catch { throw new InputError('Send a JSON body.'); }
    const request = parseRequest(body);

    // The brain comes from the database, never from the request.
    const brain = await admin.rpc('read_active_brain_for_mcp', { p_user: userId });
    if (brain.error) throw new Error('brain read failed: ' + brain.error.message);
    const company = pickCompany(brain.data, request.company);
    const isCell = request.action === 'generate_icp_cell', isTranscript = request.action === 'analyze_transcript';
    const prospect = isCell || isTranscript ? null : pickProspect(company, request.prospectId);
    const inputs = isCell ? cellInputs(company, request.segmentId, request.personaId, request.offeringIds) : null;

    const limit = Math.max(1, Number(Deno.env.get('AGENT_DAILY_LIMIT') ?? 40) || 40);
    const claim = await admin.rpc('claim_agent_run', { p_user: userId, p_action: request.action, p_limit: limit });
    if (claim.error) throw claim.error;
    if (!claim.data) return json(429, { error: `Daily agent limit (${limit}) reached. Try again tomorrow.` });
    runId = claim.data as string;

    const firecrawlKey = Deno.env.get('FIRECRAWL_API_KEY');
    const site = prospect && request.research && firecrawlKey && typeof prospect.website === 'string' && prospect.website.trim() ? await readWebsite(prospect.website, firecrawlKey) : '';
    const ctx = buildBrainContext(company, inputs ? [...inputs.roots, ...inputs.linked].map(x => `${x.layer}:${x.id}`) : []);

    const budget = Math.min(MAX_MODEL_MS, startedAt + DEADLINE_MS - Date.now() - 5000);
    if (budget < MIN_MODEL_MS) throw new Error('Ran out of time before the analysis step.');
    const client = new Anthropic({ apiKey: anthropicKey, timeout: budget, maxRetries: 0 });
    const response = await client.messages.create({
      model: Deno.env.get('ANTHROPIC_MODEL') || 'claude-sonnet-5-5',
      max_tokens: 8000,
      system: SYSTEM_PROMPTS[request.action],
      messages: [{ role: 'user', content: buildUserPrompt(request, ctx, prospect, site, inputs ? focusText(request, inputs) : '') }],
      output_config: { effort: request.action === 'sequence' || isCell || isTranscript ? 'medium' : 'low', format: { type: 'json_schema', schema: SCHEMAS[request.action] as Record<string, unknown> } },
    });
    if (response.stop_reason === 'refusal') throw new Error('The model declined this request.');
    if (response.stop_reason === 'max_tokens') throw new Error('The answer was cut off. Try again.');
    const text = response.content.map(b => (b.type === 'text' ? b.text : '')).join('');
    const result = finalize(request.action, parseModelJson(text), ctx, request, ctx.text + '\n' + (prospect ? prospectText(prospect) : '') + '\n' + site, company);

    await admin.from('agent_runs').update({ status: 'succeeded', finished_at: new Date().toISOString() }).eq('id', runId);
    return json(200, {
      ok: true, action: request.action, result,
      company: { id: String(company.id ?? ''), name: String(company.name ?? '') },
      prospect: prospect ? { id: String(prospect.id ?? ''), name: String(prospect.name ?? '') } : null,
      // What the cell was built from, so the app can tell later when it has gone stale.
      basis: inputs ? [...inputs.roots, ...inputs.linked] : undefined,
      used_website: !!site,
      usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens },
    });
  } catch (e) {
    console.error('brain-agents failed', e);
    if (runId) await admin.from('agent_runs').update({ status: 'failed', error: clip(String((e as Error)?.message ?? e), 300), finished_at: new Date().toISOString() }).eq('id', runId);
    if (e instanceof InputError) return json(400, { error: e.message });
    return json(502, { error: describeFailure(e) || `The agent failed (build ${BUILD}). Please try again.` });
  }
});
