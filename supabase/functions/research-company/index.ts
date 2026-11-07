// Supabase Edge Function: research a company and return Octave-style brain layers.
// Pipeline: Firecrawl (map + scrape the company site) -> optional treg data calls -> Claude (structured output).
// Secrets (set with `supabase secrets set`, never in the browser or the repo):
//   FIRECRAWL_API_KEY, ANTHROPIC_API_KEY            required
//   TREG_TOKEN, TREG_CALLS                          optional treg enrichment (see lib.ts parseTregCalls)
//   ANTHROPIC_MODEL (default claude-sonnet-5-5), RESEARCH_DAILY_LIMIT (default 5)   optional
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import Anthropic from 'npm:@anthropic-ai/sdk@1.6.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import {
  ConfigError, InputError, OUTPUT_SCHEMA, SYSTEM_PROMPT, buildUserPrompt, clip, finalizeResearch,
  normalizeDomain, numberSources, parseModelJson, parseTregCalls, pickPages,
} from './lib.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Supabase cuts requests off at 150 s, so every step has its own shorter deadline.
const MAX_PAGES = 8;
const FIRECRAWL = 'https://api.firecrawl.dev/v2';

async function firecrawl(path: string, key: string, body: unknown, ms: number) {
  const res = await fetch(FIRECRAWL + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  if (!res.ok) throw new Error(`Firecrawl ${path} returned ${res.status}`);
  return await res.json();
}

async function tregCall(token: string, id: string, query: Record<string, string>) {
  const qs = new URLSearchParams(query).toString();
  const url = `https://treg.to/call/${encodeURIComponent(id)}${qs ? '?' + qs : ''}`;
  const res = await fetch(url, {
    headers: { 'X-Treg-Token': token, 'X-Treg-Route-Max-Cost': '0.05' }, // hard ceiling per call, in USD
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`treg ${id} returned ${res.status}`);
  return { url, text: clip(await res.text(), 8000) };
}

async function research(website: string, companyName: string, env: Record<string, string | undefined>) {
  const { host, origin } = normalizeDomain(website);

  // 1. Find the pages worth reading. A failed map falls back to the homepage alone.
  let links: { url: string }[] = [];
  try {
    const map = await firecrawl('/map', env.FIRECRAWL_API_KEY!, { url: origin, search: 'pricing product customers about solutions', limit: 200, sitemap: 'include' }, 30000);
    links = Array.isArray(map?.links) ? map.links : [];
  } catch (e) { console.warn('map failed', (e as Error).message); }
  const pages = pickPages(links, origin, host, MAX_PAGES);

  // 2. Read pages and call treg in parallel.
  const tregCalls = env.TREG_TOKEN ? parseTregCalls(env.TREG_CALLS, host, companyName || host) : [];
  const [scraped, treg] = await Promise.all([
    Promise.allSettled(pages.map(async (url) => {
      const r = await firecrawl('/scrape', env.FIRECRAWL_API_KEY!, { url, formats: ['markdown'], onlyMainContent: true, timeout: 30000 }, 40000);
      const text = String(r?.data?.markdown ?? '').trim();
      if (!text) throw new Error('empty page');
      return { url, title: String(r?.data?.metadata?.title ?? url), text };
    })),
    Promise.allSettled(tregCalls.map(async (c) => {
      const r = await tregCall(env.TREG_TOKEN!, c.id, c.query);
      return { url: r.url, title: 'treg data: ' + c.id, text: r.text };
    })),
  ]);
  const items = [...scraped, ...treg].flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
  for (const r of [...scraped, ...treg]) if (r.status === 'rejected') console.warn('source failed', String(r.reason));
  if (!scraped.some(r => r.status === 'fulfilled')) throw new Error('Could not read the company website.');
  const sources = numberSources(items);

  // 3. Ask Claude for the layers. Structured output guarantees parseable JSON; finalizeResearch still
  //    drops anything that does not cite a real source.
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 105000, maxRetries: 0 });
  const response = await client.messages.create({
    model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    max_tokens: 16000,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: buildUserPrompt(companyName, host, sources) }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
  });
  if (response.stop_reason === 'refusal') throw new Error('The research model declined this request.');
  if (response.stop_reason === 'max_tokens') throw new Error('The research answer was cut off. Try again.');
  const text = response.content.map(b => (b.type === 'text' ? b.text : '')).join('');
  const result = finalizeResearch(parseModelJson(text), sources, new Date().toISOString(), () => crypto.randomUUID());

  return {
    ok: true,
    company: { name: companyName || host, host },
    summary: result.summary,
    layers: result.layers,
    gaps: result.gaps,
    dropped: result.dropped,
    sources: sources.map(s => ({ id: s.id, url: s.url, title: s.title })),
    usage: { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });

  let runId: string | null = null;
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const env = {
      FIRECRAWL_API_KEY: Deno.env.get('FIRECRAWL_API_KEY'),
      ANTHROPIC_API_KEY: Deno.env.get('ANTHROPIC_API_KEY'),
      ANTHROPIC_MODEL: Deno.env.get('ANTHROPIC_MODEL'),
      TREG_TOKEN: Deno.env.get('TREG_TOKEN'),
      TREG_CALLS: Deno.env.get('TREG_CALLS'),
    };
    for (const k of ['FIRECRAWL_API_KEY', 'ANTHROPIC_API_KEY'] as const) {
      if (!env[k]) throw new ConfigError(`${k} is not set.`);
    }

    // Only a signed-in user may spend money. The gateway also accepts the public anon key, so check the user.
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data, error } = jwt ? await admin.auth.getUser(jwt) : { data: null, error: new Error('missing token') };
    if (error || !data?.user) return json(401, { error: 'Sign in to research a company.' });

    let body: Record<string, unknown> = {};
    try { body = await req.json(); } catch { throw new InputError('Send a JSON body with a website.'); }
    const companyName = typeof body.companyName === 'string' ? body.companyName.trim().slice(0, 120) : '';
    const { host } = normalizeDomain(body.website);
    if (env.TREG_TOKEN) parseTregCalls(env.TREG_CALLS, host, companyName || host); // fail on bad config before claiming a run

    const limit = Math.max(1, Number(Deno.env.get('RESEARCH_DAILY_LIMIT') ?? 5) || 5);
    const claim = await admin.rpc('claim_research_run', { p_user: data.user.id, p_domain: host, p_limit: limit });
    if (claim.error) throw claim.error;
    if (!claim.data) return json(429, { error: `Daily research limit (${limit}) reached. Try again tomorrow.` });
    runId = claim.data as string;

    const result = await research(String(body.website), companyName, env);
    await admin.from('research_runs').update({ status: 'succeeded', finished_at: new Date().toISOString() }).eq('id', runId);
    return json(200, result);
  } catch (e) {
    console.error('research-company failed', e);
    if (runId) {
      await admin.from('research_runs').update({ status: 'failed', error: clip(String((e as Error)?.message ?? e), 300), finished_at: new Date().toISOString() }).eq('id', runId);
    }
    if (e instanceof InputError) return json(400, { error: e.message });
    if (e instanceof ConfigError) return json(500, { error: 'Research is not configured on the server yet.' });
    return json(502, { error: 'Research failed. Please try again.' });
  }
});
