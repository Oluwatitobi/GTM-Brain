# Supabase setup

The integration code is ready. No Supabase project is connected or schema applied yet.

1. Create or select your Supabase project.
2. Run `supabase/migrations/202611070001_gtm_brains.sql` once in the project's SQL Editor (or apply it as a migration).
3. Enable email/password authentication under Authentication. Set the Site URL and allowed confirmation redirects to the deployed app URL. If using local development, serve the app over localhost HTTP instead of file:// for a stable origin. New accounts may need email confirmation, depending on your project settings.
4. In the app, open **Cloud account**. Enter the project's HTTPS URL and **publishable key** (or legacy **anon** key). Do not use a secret/service_role key. These public values are saved in this browser, not committed to source.
5. Create an account or sign in. Your Supabase Auth account is separate from the account used to open a private Sites app.
6. If no cloud record exists, explicitly choose **Upload current workspace** or **Start empty**.
7. To use another device, enter the same project connection details and sign in to the same account.

## Storage behavior

One `gtm_brains` row holds each authenticated user's company workspaces, knowledge, prospects, drafts, and activity as JSON. This preserves the current app model; it is not a normalized CRM or multi-user team-sharing implementation.

Row Level Security restricts reads/writes to `auth.uid() = user_id`; anonymous database access has no table grants. No admin credentials are needed in the browser. The save RPC uses an expected revision to prevent silent stale-device overwrites.

Changes are also cached in this browser per project and user. Network failures retain pending changes; use **Sync now** to retry. When conflicts occur, export the current workspace, then load the cloud version and manually reapply wanted edits. The app does not merge concurrent edits automatically. Other devices load the latest data on sign-in or **Reload cloud version**; live Realtime push is not configured.

Signing out returns to the original local browser workspace. It does not copy the signed-in user's cloud data into the shared local workspace. Account-specific pending caches remain on the device for recovery after that account signs in again.

## Validation

`node verify.cjs` checks existing app behavior. `node --test cloud-sync.test.cjs` checks serialized writes, latest-edit retention, retry after network failure, revision conflicts, session stops, user-scoped reads, and invalid server responses.

A live authentication/database test and row-level-policy test require the user's project and migration. Browser visual QA is not yet completed. AI generation remains separate and is not added by this database integration.

Official references:
- https://supabase.com/docs/guides/getting-started/api-keys
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/reference/javascript/auth-signinwithpassword

## Company research function (Edge Function)

`supabase/functions/research-company` researches a company from its website and returns Octave-style brain layers (offerings, segments, personas, use cases, competitors, proof, buying triggers). Each item cites the pages it came from, and items without a real source are dropped. The app does not call it yet; the in-app "Research company" button is the next step.

Pipeline: Firecrawl maps and scrapes the company's site, optional treg calls add data, then Claude turns everything into structured layers. Web content is treated as untrusted data and the model's output is checked against the sources that were actually read.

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

Settings (all optional): `RESEARCH_DAILY_LIMIT` (runs per user per 24 hours, default 5) and `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`, chosen for speed and cost because Supabase ends requests after 150 seconds).

Validation: `node --test research.test.mjs` covers the logic. The function itself, the live APIs and the database limit have not been run against a real project yet.
