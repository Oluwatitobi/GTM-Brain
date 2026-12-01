# Free-tier deployment: Cloudflare Workers + D1

This is the preferred hosted deployment for the no-subscription requirement. D1 is persistent SQLite; Workers serves the existing app and account-authenticated research API from the same origin. Keep the Cloudflare account on Workers Free. No paid plan or Render service is required or provisioned by these files.

## Current deployment

Published on 2026-12-01 at https://iconic-gtm-brain.iconic-gtm-cloudflare.workers.dev using D1 `iconic-gtm-research` in WEUR. The owner's verified seven-company workspace was seeded into only that account/workspace's records. No other account receives that research. Public HTTPS checks passed: app and parser assets return 200, anonymous/invalid research sessions return 401, foreign origins return 403, and private database paths return 404. The owner reports adding the new Supabase redirect URL. Production signed-in browser behavior and a real second-account login still need verification.

The owner confirmed that the signed-in panel loads all seven companies. Automatic public research is implemented: the selected company starts a bounded research step on startup/status requests, and a 15-minute scheduled worker drains unfinished jobs without an open browser. Completed companies refresh on demand through Research now. Initial live validation crawled two Helicode pages and saved three source-supported AI claims; this is not a claim that all companies have finished researching.

## Brain layers synchronization

`GET /knowledge-api/layer-updates?company=ID` projects current, sourced claims into compatible legacy Brain layers and returns the verified account/workspace identity. The signed-in app imports these automatically on startup, after graph updates and approximately every 30 seconds while visible. Reopening the app catches up with research completed while it was closed. Writes use the existing account's cloud-save engine and optimistic revision checks; the research Worker does not store user refresh tokens or write through an administrator key.

Products map to Offerings, competitors to Competitors, sourced pain points/use cases to Use cases, reported customers to Reference customers (or Proof in the older interface), and explicitly labelled observed company signals to Triggers. Supported role/segment/proof/objection/alternative claims map only to their corresponding layer. Staff identities, internal technologies and parent organizations stay in the graph rather than being misrepresented as buyer personas, products or competitors.

Imports match stable graph IDs and exact normalized names. They update graph-generated fields while preserving manual edits, links, qualifying questions, inactivity and user deletions. Citations and revision history remain available. If current sources stop supporting an untouched graph-managed entry, it is marked inactive rather than deleted. Incomplete result sets never retire entries. The graph remains the research source; the older Brain layers screen becomes an automatically updated projection.

## Autonomous research and graph enrichment

Company websites come from the saved website, an existing URL-shaped company name, or matching domains in existing citations. Invalid websites fall back to cited domains; missing domains remain a visible gap. New company creation accepts a website once and research runs automatically. No upload or research-start button is required.

The worker respects robots rules, follows same-site redirects only, discovers relevant pages through sitemaps and links, and reads up to 12 pages per company cycle. It prioritizes pricing, products, customers/proof, hiring, team, security, competitor comparisons and news. Each bounded step reads two pages. HTML is truncated at 1 MiB; extracted text is limited to 60,000 characters per page. Public news RSS references supplement the company website. Blocked or JavaScript-only sources can remain gaps; the pipeline cannot guarantee exhaustive public-web coverage.

Workers AI uses `@cf/ibm-granite/granite-4.0-h-micro` to extract people, technology, funding, jobs, competitors, parent organizations, signals, products, customers and pain points. Each retained claim must include a supporting quotation present in the source, including the named entity. Unsupported output is dropped. The label is **source-supported AI extraction**, not independently verified fact. No economic buyer, intent or relationship is invented to fill a gap.

Entity resolution uses exact evidenced email when present, or a company-scoped normalized name. Names alone never merge people across companies. Claims preserve source, quotation, document ID and observation time. Observation time is when the source was checked, not necessarily the date a market event occurred. Source versions remain archived; current retrieval selects the latest source version. Account briefs surface supported claims, citations, relationships and remaining research gaps.

`research_jobs` stores leases, progress, errors and next refresh dates; `auto_sources` tracks current source versions; `identities` and `claims` store resolution and provenance; `analysis_runs` records enrichment errors/retries. No refresh tokens, passwords or service-role credentials are stored. First-party CRM, call, email, visitor and webinar data require actual connected sources and are not fabricated from public pages. The existing workspace's prospects, notes, activity and drafts are imported, but no external CRM connector has been configured.

Workers AI has a free 10,000-neuron daily allowance. Exhaustion can defer enrichment; the crawler retains public text and records the error instead of switching to a paid provider. The production schedule remains 15 minutes: an attempted one-minute cadence was rejected by automatic approval review due to quota-exhaustion risk.

## Current free limits

As checked on 2026-12-01: Workers Free has 100,000 requests/day and 10 ms CPU per invocation. D1 Free includes 5 million rows read/day, 100,000 written/day, 5 GB total storage across up to 10 databases, and a 500 MB cap per database. This app uses one shared database with account/workspace scoping on every private query. Free-tier exhaustion can interrupt requests; this is not unlimited free hosting.

Official limits: https://developers.cloudflare.com/d1/platform/pricing/ and https://developers.cloudflare.com/d1/platform/limits/ and https://developers.cloudflare.com/workers/platform/pricing/

## Deploy

1. Run `npm ci` in `knowledge-graph/` for the pinned document parser, then `npm ci` in this directory for the pinned Wrangler CLI.
2. Run `npx wrangler login` and authorize your Cloudflare account in the browser.
3. Run `npx wrangler d1 create iconic-gtm-research`.
4. Put its returned database UUID in `wrangler.jsonc` as `database_id`.
5. Run `npx wrangler d1 execute iconic-gtm-research --remote --file=schema.sql`, then `npx wrangler d1 execute iconic-gtm-research --remote --file=research-schema.sql`. Apply the base schema only to the new empty database; later schema changes need migrations.
6. Run `npm run deploy`. The build copies the pinned parser, PDF worker and licenses into static assets. No research data is bundled.
7. Add the resulting workers.dev URL (or custom domain) to Supabase's authorized Site/redirect URLs, following the existing SUPABASE-SETUP.md. Use the same existing Supabase project and publishable key. No service-role key is used.
8. Sign in. Your own verified workspace initializes automatically. Create a second/new account and check that research does not cross accounts. Upload a searchable PDF, retrieve it and restart/redeploy to confirm persistence.

Each user imports their own current Supabase workspace on first use. For an optional initial seed, `export-sql.mjs workspace.json OWNER_UUID private-output.sql` produces escaped, chunked SQL for a verified account; never commit the private SQL. The current owner's seven-company seed has already been applied. Old unowned cloud rows remain excluded.

## Document and RAG behavior

Documents are parsed locally in the user's browser with the pinned OfficeParser bundle and PDF worker, with remote assets and OCR disabled. Original bytes upload in 128 KiB authenticated parts into account/company-scoped D1 rows; extracted text is chunked for full-text retrieval. Limits: 25 MB original file and 250,000 extracted characters per document on the free hosted backend. Larger text documents need splitting. Empty/scanned PDFs require OCR first. Formats match the local service; unsupported binaries need conversion.

Imported workspace snapshots, graph entities, recorded links and source references are preserved by revision. A monotonic current-revision pointer prevents an older concurrent request from replacing new research. Search uses only current workspace records plus independent uploaded documents/findings. Every query includes the verified account/workspace; request parameters cannot select another account. Switching accounts clears the research panel and prevents later files in a bulk upload from reaching the new account.

Full-text cited evidence packs and graph retrieval work without a model API. Workers AI is connected for sourced entity extraction. General generated answers and semantic embeddings are not configured in the hosted backend. The local SQLite library includes an optional embedding adapter.

Original upload parts are retained in `uploads` and linked through `documents.upload_id`; a failed/abandoned upload can leave incomplete parts. Administrators can remove old unreferenced parts using a scoped maintenance query. D1 snapshots accumulate and count toward storage, so monitor usage and define a retention policy before high-volume production use. Browser extraction avoids spending Workers CPU on document parsing, but large workspace syncs still need live free-tier CPU/usage monitoring.

## Validation status

Automated tests run graph/import/search SQL against real SQLite through a D1-shaped adapter, including two-account isolation, current/history selection, uploaded originals, monotonic revisions and Worker auth routing. Wrangler dry-run, local D1 schema execution, live deployment, live seed import, live full-text query and unauthenticated HTTPS checks passed. Real browser document parsing, sustained free-tier CPU performance and a real two-account production sign-in test remain to be verified.
