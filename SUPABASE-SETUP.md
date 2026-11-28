# Account setup for the workspace owner

Visitors sign in or create an account. They do not configure their own Supabase project.

1. Select one Supabase project and apply `supabase/migrations/202611070001_gtm_brains.sql` through its SQL Editor or migration tooling. Confirm RLS and the save RPC are active.
2. The owner-supplied project URL and public publishable key are set in `dist/auth-config.js`. These browser-safe values are public in the deployed bundle. Never use a secret, service_role key, or database password. Configuration is present; live auth and database verification remain pending.
3. Enable email/password signup in Supabase Authentication. Set the Site URL to `https://iconic-gtm-context.ovalwhale8.chatgpt.site/` and allow both that exact URL and `https://iconic-gtm-context.ovalwhale8.chatgpt.site/?flow=recovery` as redirects. For local tests, serve `dist` over localhost HTTP and add its origin and recovery URL separately; do not use file://.
4. Keep the standard Supabase confirmation/recovery templates that return through its verification endpoint. The browser SDK detects callbacks and exchanges PKCE codes. Users should open confirmation and reset links in the same browser where they started the request. Expired or cross-browser PKCE links may need a new request.
5. Google is optional. Configure the provider and authorized callback in Supabase/Google first, then set `googleEnabled: true`. It remains hidden while false. No Google provider has been verified.
6. Run `npm ci`, `npm test`, and `node verify.cjs`. Optional native Chrome checks: `npm run test:browser` (set `CHROME_PATH` outside Windows).
7. Verify real signup, email confirmation, sign-in, sign-out, password reset/update, and cross-device sync against the owner's project. Verify that one user's token cannot read or write another user's row. Mocked tests do not prove live RLS or provider configuration.
8. Compare current hosted source before publishing through Sites, reusing `.openai/hosting.json`. Preserve the current audience. Sites access and Supabase accounts are separate: the current hosting audience still permits only the owner.

## Existing data and caches

Central configuration takes precedence over old browser project settings. When central values are blank, a validated `context-supabase-config-v1` browser connection remains a compatibility fallback. An invalid central configuration fails closed rather than falling back to another project. Existing settings and local data are never deleted automatically.

One `gtm_brains` row contains each user's companies, notes, prospects, drafts, and activity. RLS and the expected-revision save RPC protect access and prevent silent overwrites. Cache keys remain scoped by project URL and user ID. Signing out hides and clears rendered workspace content, retaining pending account caches for the same user's next sign-in.

For an empty cloud account, choose **Start a new workspace**. Shared browser workspaces are not offered for import because their ownership cannot be established. The original browser backup is retained. Existing cloud accounts load their own record and user-scoped unsynced cache. Data requests use an account-specific bearer token, and returned rows must match the current user ID. The active email is visible in the workspace header. Signing out of ChatGPT does not sign out of the separate GTM Brain account.

Failed saves stay in the account cache; use **Account → Sync now** to retry. Conflicts pause writes: export current work, then load the cloud version. There is no automatic merge or Realtime push. Export backups for important changes.

## Verification status

See `docs/LOGIN-PROGRESS.md` for the latest checkpoint and environment blockers. Live Supabase configuration, live RLS checks, visual QA, and publication remain pending. AI generation is separate from this login change.

Official references:
- [API keys](https://supabase.com/docs/guides/api/api-keys)
- [Auth events](https://supabase.com/docs/reference/javascript/auth-onauthstatechange)
- [Sign up and confirmation redirects](https://supabase.com/docs/reference/javascript/auth-signup)
- [Password recovery](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail)
- [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Company research function (Edge Function)

`supabase/functions/research-company` researches a company from its website and the web, and returns Octave-style brain layers (offerings, segments, personas, use cases, competitors, proof, buying triggers) plus drafts of the six Context library fields (offer, ICP, positioning, proof, voice, competitors). Each item cites the pages it came from, and items without a real source are dropped. In the app, use **Brain layers > Research company**: results appear for review, drafted fields only ever fill empty fields, and nothing is saved until you click **Add selected** or **Add all**.

Pipeline: Firecrawl maps and scrapes the company's own site (up to 8 pages) and runs three web searches for third-party context (competitors, comparisons and reviews, funding and news). Third-party sources are guaranteed a share of what the model reads, so a company with long pages cannot crowd out the pages that name its competitors, optional treg calls add data, then Claude turns everything into structured output. Sources are labelled by kind (company site, web search, treg), and claims that rest only on a third party get lower confidence. Web content is treated as untrusted data and the model's answer is checked against the sources that were actually read.

1. Apply `supabase/migrations/202611070002_research_runs.sql` in the SQL Editor. It adds the per-user daily limit that protects your API spend, because sign-ups are open.
2. Set the secrets. Run this on your own machine, and never paste keys into chat, source code or the browser:

   ```bash
   supabase secrets set FIRECRAWL_API_KEY=... ANTHROPIC_API_KEY=... --project-ref <project-ref>
   ```

3. Optional, to add treg data: find a company-data tool with `treg catalog search "company firmographics by domain"` and read its parameters with `treg catalog get <id>`. Then set `TREG_TOKEN` and `TREG_CALLS`, a JSON array of at most 3 calls. `{domain}` and `{company}` are replaced:

   ```bash
   supabase secrets set TREG_TOKEN=... 'TREG_CALLS=[{"id":"<tool id>","query":{"domain":"{domain}"}}]' --project-ref <project-ref>
   ```

   Each treg call is capped at $0.05. Without these secrets the function runs on Firecrawl and Claude only.
4. Deploy: `supabase functions deploy research-company --project-ref <project-ref>`.

Failed runs do not use up the daily limit: apply `supabase/migrations/20261112150000_failed_runs_do_not_count.sql` (it covers research and the agents). A person's total attempts, failed or not, are still capped at three times the limit per 24 hours, so a failure loop cannot keep spending on the paid APIs.

Settings (all optional): `RESEARCH_DAILY_LIMIT` (runs per user per 24 hours, default 5), `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`, chosen for speed and cost because Supabase ends requests after 150 seconds) and `RESEARCH_WEB_SEARCH=off` (skips the web searches and reads only the company's own site; each run uses fewer Firecrawl credits).

Validation: `npm test` covers the logic and the in-app flow with a mocked function. The function itself, the live Firecrawl, treg and Anthropic calls, and the database limit have not been run against a real project yet.

## Connect other tools (MCP server, read-only)

`supabase/functions/brain-mcp` lets other tools read the signed-in user's GTM Brain over MCP (the Model Context Protocol): Claude Code, Cursor, Codex, or any agent or HTTP tool that can send a request header. It is read-only. Fourteen tools: `get_context_pack` (a ready-to-use text pack for writing outreach), `get_company_context`, `get_layers` (with structured fields and links), `search_brain`, `list_companies`, `list_prospects`, `get_prospect`, `list_knowledge_notes`, `get_knowledge_note`, and five for the Octave-style features: `list_motions`, `get_motion` and `find_motion_icp` (messaging for a persona in a segment, each cell marked ready or needs refresh, with the reasons), `list_suggestions` (proposed changes waiting for review, with their evidence) and `list_changes` (recent changes, without the old and new text). Drafts and the activity log are never exposed, and there are no write tools. The server version is 1.1.0; redeploy `brain-mcp` to get the new tools.

1. Run `supabase/migrations/20261111160000_mcp_tokens.sql` in the SQL Editor. It adds a token table, in which only a hash of each token is stored, and four functions.
2. Deploy the function **with JWT checking turned off**. Callers send their own access token, not a Supabase sign-in token, so the gateway must not require one. The function checks the token itself. No new secrets are needed.

   ```bash
   npx supabase functions deploy brain-mcp --no-verify-jwt --use-api --project-ref <project-ref>
   ```

3. In the app, click **Connect tools** in the sidebar, name a token (for example "Claude Code") and create it. The token is shown once. Copy the ready-made command for your tool. You can create up to 5 active tokens and revoke any of them at any time.
4. To test from a terminal:

   ```bash
   curl -s -X POST https://<project-ref>.supabase.co/functions/v1/brain-mcp -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   ```

How it stays private: a token maps to one user, and the function reads only that user's active workspace, using the same owner check as the table's own policy. It never reads the old quarantined table. Tokens can be revoked instantly. Text that came from the web or from AI is returned as data with a notice not to treat it as instructions, but a connected AI tool can still be influenced by such text, so connect only tools you trust, and revoke tokens you no longer use.

Limits of this version: the claude.ai and ChatGPT web connectors need a sign-in (OAuth) flow that this version does not provide, so use tools that accept an access-token header. It answers single requests only (no streaming or sessions), and it has no rate limit yet.

Validation: `npm test` covers the protocol, every tool, and the in-app panel. `supabase/tests/mcp_tokens_isolation.sql` checks the token isolation, and it passed on a local PostgreSQL 16 with a stand-in for Supabase's roles. Their other two SQL tests could not run there because a migration calls `public.gtm_workspace_is_quarantined()`, which no migration in this repository defines. The function was run locally over HTTP with a stand-in database client. It has not been deployed to a real Supabase project yet.

## Brain agents (Edge Function)

`supabase/functions/brain-agents` is the function behind four things in **Brain layers**:

- **Agents** tab: *Check fit*, *Write sequence* and *Prep call* for a prospect.
- **Motions** tab: a messaging cell for each persona and segment, built from the brain items they rely on. The app records which items (and which version of each) a cell was built from, so it can say when a cell is out of date and why.
- **From calls** tab: paste a call transcript and get proposed brain updates. Each carries a quote the server has checked really appears in the transcript, and lands in **Suggestions**, never straight in the brain.
- Every answer cites brain items that exist; references to anything else are dropped, and figures that are not in the brain or the prospect's details are flagged.

The function reads the signed-in user's saved brain on the server (it never trusts brain text sent from the browser) and calls Claude. Transcripts are used for the request and are not stored or logged.

1. Run both migrations in the SQL Editor, in this order: `supabase/migrations/20261112090000_agent_runs.sql` (the per-user daily limit that protects your API spend) and `supabase/migrations/20261112090100_hide_run_errors.sql` (stops signed-in users reading the internal error text of runs, including research runs).
2. Secrets: `ANTHROPIC_API_KEY` is required. `FIRECRAWL_API_KEY` is optional and lets *Check fit*, *Write sequence* and *Prep call* read the prospect's website. These are the same secrets research uses, so nothing new is needed if research already works. Never paste keys into chat.
3. Deploy with normal JWT checking (signed-in users only):

   ```bash
   supabase functions deploy brain-agents --project-ref <project-ref>
   ```

4. Redeploy `brain-mcp` so connected tools can read motions, suggestions and changes.
5. Republish the site (the new tabs are in `dist/`).

Settings (optional): `AGENT_DAILY_LIMIT` (runs per user per 24 hours, default 40; each fit check, sequence, call prep, cell or transcript counts as one) and `ANTHROPIC_MODEL`.

Validation: `npm test` covers the logic, every in-app flow with a mocked function, the staleness rules (the browser, the agents function and the MCP server are checked against each other), and the Markdown and JSON export. The function was run over HTTP under Deno with stand-ins for Supabase and Anthropic, and `supabase/tests/agent_runs_limit.sql` passed on a local PostgreSQL 16 with a stand-in for Supabase's roles. It has not been run against a real Supabase project, the real Anthropic API or Firecrawl. A cell or a sequence takes roughly half a minute with a real model; that timing has not been measured against Supabase's 150 second request limit.

## Export

**Brain layers > Export** downloads the brain as Markdown (readable by people and pasteable into any AI tool) or JSON (for other systems): company context, active layers with fields, links and sources, motions with their messaging, and knowledge notes. Prospects, email drafts, activity, change history and suggestions are never included. Items you switched off are left out unless you tick the box.

## Scored fit check, richer fields and guidance

- **Qualifying questions.** Offerings, segments and personas can hold up to 12 questions each, with a type (Good fit or Disqualifier) and a weight (Low, Medium, High, Instant). **Check fit** answers each applicable question with yes, no or unknown and a piece of evidence, and the **server** computes the score from those answers: the weight of yes answers to good-fit questions, minus yes answers to disqualifiers, divided by the good-fit questions that could be answered. A yes on an Instant disqualifier makes the score 0; a yes on an Instant good-fit question makes it at least 90. Unknown answers are left out. Questions on a persona or segment that was not matched do not count. With no questions, Check fit works as before.
- **Richer fields** on every layer (for example competitors: why we win and why we lose; alternatives: who champions it and hidden costs). Existing items are untouched; new fields are optional.
- **Guidance** tab: standing instructions per kind of item for generating, refining and matching. The AI follows them on top of its fixed rules and cannot be told to break those rules.
- No new migration. Redeploy `brain-agents` and `brain-mcp` (connected tools now see qualifying questions).

## Agent controls and grounding

- **Sequence and call options** (Agents tab): sequence type (cold, warm, inbound, custom), reading level, email length, focus, one call to action per email, up to 400 characters of extra instructions, and a call prep method (SPIN, BANT, MEDDIC, SPICED, Challenger, CHAMP). Cold sequences are always 40 to 80 words per email, so the length setting only applies to the other types. Choices are checked again on the server.
- **Every answer** shows a grounding verdict (High, Medium or Low, with a one-sentence reason) and which library items it used. Low means the brain was thin for this prospect. Sequence emails show their word count and a flag when they run over the limit; call prep questions show which part of the chosen method they cover.
- No new migration. Redeploy `brain-agents`; nothing else changes.
